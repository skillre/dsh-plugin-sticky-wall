import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { migrateNotes } from '../src/migrate.js'
import { parseNoteFile } from '../src/frontmatter.js'
import { StickyWallStore } from '../src/store.js'
import { LIMITS, MIGRATION_MARKER, type Note } from '../src/types.js'

/**
 * Migration tests work on real directories.
 *
 * The contract being tested is almost entirely about FILESYSTEM state — a
 * staging directory, one atomic rename, and "no partial state on failure" — so a
 * fake filesystem would test the mock instead of the behaviour.
 */
const created: string[] = []

/** A fresh parent directory; each test builds its own notes dir inside it. */
async function sandbox(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'sticky-wall-migrate-'))
  created.push(dir)
  return dir
}

afterEach(async () => {
  for (const dir of created.splice(0)) await rm(dir, { recursive: true, force: true })
})

/** A fixed clock so the marker content is deterministic. */
const clock = (): Date => new Date(Date.UTC(2026, 4, 1, 12, 0, 0))

/** One legacy note, spanning every attribute the migration has to carry. */
function legacyNote(index: number, overrides: Partial<Note> = {}): Note {
  return {
    id: `note-${String(index)}`,
    title: `Title ${String(index)}`,
    body: `Body ${String(index)}\n\nwith a second paragraph`,
    tags: ['work', `tag-${String(index)}`],
    color: index % 2 === 0 ? 'pink' : 'green',
    pinned: index === 0,
    archived: index === 2,
    createdAt: `2026-03-0${String((index % 8) + 1)}T10:00:00.000Z`,
    updatedAt: `2026-03-0${String((index % 8) + 1)}T11:30:00.000Z`,
    layout: index === 1 ? null : { x: index * 40 - 60, y: index * 25 + 10, rotate: -1.5, width: 'md' },
    ...overrides,
  }
}

/** Every `.md` basename in a directory, sorted for stable comparison. */
async function mdFiles(dir: string): Promise<string[]> {
  return (await readdir(dir)).filter((name) => name.endsWith('.md')).sort()
}

describe('migrateNotes', () => {
  it('migrates every legacy note into one .md file each', async () => {
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    const legacy = Array.from({ length: 5 }, (_, index) => legacyNote(index))

    const result = await migrateNotes({ notesDir, readLegacy: async () => legacy, now: clock })
    expect(result).toEqual({ migrated: true, reason: 'migrated', count: 5 })
    expect(await mdFiles(notesDir)).toEqual(legacy.map((note) => `${note.id}.md`).sort())
    // No staging directory is left behind.
    expect(await readdir(dir)).toEqual(['sticky-notes'])
  })

  it('writes a marker recording where the notes came from and how many', async () => {
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    const legacy = [legacyNote(0), legacyNote(1)]
    await migrateNotes({ notesDir, readLegacy: async () => legacy, now: clock })
    const marker = JSON.parse(await readFile(join(notesDir, MIGRATION_MARKER), 'utf8')) as Record<string, unknown>
    expect(marker).toMatchObject({ from: 'skillre_sticky_wall', count: 2, sourceCount: 2, at: '2026-05-01T12:00:00.000Z' })
  })

  it('verifies the round-trip, so a mangled file fails the migration', async () => {
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    const legacy = [legacyNote(0)]
    await migrateNotes({ notesDir, readLegacy: async () => legacy, now: clock })
    // The verification is a real read-back through the parser: every attribute
    // must come back byte-identical, not merely be present in the file.
    const parsed = parseNoteFile(await readFile(join(notesDir, 'note-0.md'), 'utf8'), {
      fallbackId: 'note-0',
      fallbackTime: '1970-01-01T00:00:00.000Z',
    })
    expect(parsed.note).toMatchObject({
      id: 'note-0',
      title: legacy[0]!.title,
      body: legacy[0]!.body,
      tags: legacy[0]!.tags,
      color: legacy[0]!.color,
      pinned: true,
      archived: false,
      layout: legacy[0]!.layout,
    })
    expect(parsed.note.createdAt).toBe(legacy[0]!.createdAt)
    expect(parsed.note.updatedAt).toBe(legacy[0]!.updatedAt)
  })

  it('does nothing when the notes directory already holds notes', async () => {
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    await mkdir(notesDir, { recursive: true })
    // A hand-written file is enough to prove the wall is already live.
    await writeFile(join(notesDir, 'existing.md'), '---\nid: existing\n---\n\nmine\n', 'utf8')
    const result = await migrateNotes({ notesDir, readLegacy: async () => [legacyNote(0)], now: clock })
    expect(result).toEqual({ migrated: false, reason: 'already-present' })
    // The existing note is untouched and no legacy note was imported over it.
    expect(await mdFiles(notesDir)).toEqual(['existing.md'])
  })

  it('does nothing when the marker is already there', async () => {
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    await mkdir(notesDir, { recursive: true })
    // A wall whose user deleted every note still must not be re-imported, so the
    // marker alone has to be enough to answer "already migrated".
    await writeFile(join(notesDir, MIGRATION_MARKER), '{"from":"skillre_sticky_wall","count":0}\n', 'utf8')
    const result = await migrateNotes({ notesDir, readLegacy: async () => [legacyNote(0)], now: clock })
    expect(result).toEqual({ migrated: false, reason: 'already-present' })
  })

  it('does nothing when the legacy wall was empty', async () => {
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    const result = await migrateNotes({ notesDir, readLegacy: async () => [], now: clock })
    expect(result).toEqual({ migrated: false, reason: 'no-legacy' })
    // An empty legacy wall must not create the directory: the next start would
    // otherwise see a notes directory and skip the retry forever.
    await expect(stat(notesDir)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('preserves a non-UUID id such as the seeded welcome note', async () => {
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    // 0.7.x seeded a note literally called `welcome`. Rewriting its id would
    // break every link the user has to it, and it is a perfectly valid file name.
    const legacy = [legacyNote(0, { id: 'welcome', pinned: true })]
    const result = await migrateNotes({ notesDir, readLegacy: async () => legacy, now: clock })
    expect(result.migrated).toBe(true)
    expect(await mdFiles(notesDir)).toEqual(['welcome.md'])
    const parsed = parseNoteFile(await readFile(join(notesDir, 'welcome.md'), 'utf8'), {
      fallbackId: 'welcome',
      fallbackTime: '1970-01-01T00:00:00.000Z',
    })
    expect(parsed.note.id).toBe('welcome')
  })

  it('preserves a null layout, meaning "never placed"', async () => {
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    const legacy = [legacyNote(0, { layout: null })]
    await migrateNotes({ notesDir, readLegacy: async () => legacy, now: clock })
    // `null` is not "origin": the Client derives a preview position from the id,
    // and writing {x:0,y:0} would stack every unplaced note in one spot.
    const parsed = parseNoteFile(await readFile(join(notesDir, 'note-0.md'), 'utf8'), {
      fallbackId: 'note-0',
      fallbackTime: '1970-01-01T00:00:00.000Z',
    })
    expect(parsed.note.layout).toBeNull()
  })

  it('preserves unknown frontmatter-ready attributes and empty titles', async () => {
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    const legacy = [legacyNote(0, { title: '', tags: [] })]
    await migrateNotes({ notesDir, readLegacy: async () => legacy, now: clock })
    const parsed = parseNoteFile(await readFile(join(notesDir, 'note-0.md'), 'utf8'), {
      fallbackId: 'note-0',
      fallbackTime: '1970-01-01T00:00:00.000Z',
    })
    expect(parsed.note.title).toBe('')
    expect(parsed.note.tags).toEqual([])
  })

  it('leaves no partial state when reading the legacy wall fails', async () => {
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    const result = await migrateNotes({
      notesDir,
      readLegacy: async () => {
        throw new Error('domain exploded')
      },
      now: clock,
    })
    expect(result).toMatchObject({ migrated: false, reason: 'failed', error: 'domain exploded' })
    // Neither the notes directory nor the staging directory may exist: a
    // half-created wall would be read as "already migrated" on the next start.
    expect(await readdir(dir)).toEqual([])
  })

  it('leaves no partial state when a legacy id cannot be a file name', async () => {
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    const result = await migrateNotes({
      notesDir,
      readLegacy: async () => [legacyNote(0), legacyNote(1, { id: '../escape' })],
      now: clock,
    })
    expect(result).toMatchObject({ migrated: false, reason: 'failed' })
    expect(await readdir(dir)).toEqual([])
  })

  it('removes a published directory the verification would reject', async () => {
    // Pin the verification by making the write produce text that cannot parse
    // back to the same note: an unserializable title is the cheapest way to get
    // past the write and fail the read-back.
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    const legacy = [legacyNote(0, { layout: { x: Number.NaN, y: 0, rotate: 0, width: 'md' } })]
    const result = await migrateNotes({ notesDir, readLegacy: async () => legacy, now: clock })
    expect(result).toMatchObject({ migrated: false, reason: 'failed' })
    // A failed verification must delete the directory so the next start retries
    // with the legacy wall still the only source of truth.
    expect(await readdir(dir)).toEqual([])
  })

  it('publishes over an empty directory a previous attempt left behind', async () => {
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    // A failed attempt can leave the directory itself, empty. POSIX `rename`
    // replaces an empty destination directory, so the retry still publishes in
    // one atomic step instead of needing a separate create.
    await mkdir(notesDir, { recursive: true })
    const result = await migrateNotes({ notesDir, readLegacy: async () => [legacyNote(0)], now: clock })
    expect(result).toMatchObject({ migrated: true, count: 1 })
    expect(await mdFiles(notesDir)).toEqual(['note-0.md'])
  })

  it('refuses to replace a directory holding files it did not create', async () => {
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    await mkdir(notesDir, { recursive: true })
    // Not a note and not a marker, so the migration is allowed to try — but it
    // must never delete a file it did not write, so the publish fails instead.
    await writeFile(join(notesDir, 'keep-me.txt'), 'precious', 'utf8')
    const result = await migrateNotes({ notesDir, readLegacy: async () => [legacyNote(0)], now: clock })
    expect(result).toMatchObject({ migrated: false, reason: 'failed' })
    expect(await readFile(join(notesDir, 'keep-me.txt'), 'utf8')).toBe('precious')
    expect(await mdFiles(notesDir)).toEqual([])
    // The staging directory is cleaned up in every failure path.
    expect(await readdir(dir)).toEqual(['sticky-notes'])
  })

  it('recovers from a stale staging directory left by an interrupted attempt', async () => {
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    // Debris from a crash mid-migration: its contents are untrusted, so they are
    // discarded rather than appended to.
    const staging = `${notesDir}.migrating`
    await mkdir(staging, { recursive: true })
    await writeFile(join(staging, 'stale.md'), 'garbage', 'utf8')
    const result = await migrateNotes({ notesDir, readLegacy: async () => [legacyNote(0)], now: clock })
    expect(result).toMatchObject({ migrated: true, count: 1 })
    expect(await readdir(dir)).toEqual(['sticky-notes'])
    expect(await mdFiles(notesDir)).toEqual(['note-0.md'])
  })

  it('is idempotent: a second run reports already-present and changes nothing', async () => {
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    const legacy = [legacyNote(0), legacyNote(1)]
    const first = await migrateNotes({ notesDir, readLegacy: async () => legacy, now: clock })
    expect(first.migrated).toBe(true)
    const before = await mdFiles(notesDir)
    const second = await migrateNotes({
      notesDir,
      readLegacy: async () => {
        throw new Error('the legacy domain must not be opened twice')
      },
      now: clock,
    })
    expect(second).toEqual({ migrated: false, reason: 'already-present' })
    expect(await mdFiles(notesDir)).toEqual(before)
  })

  it('creates the notes directory under a parent that does not exist yet', async () => {
    const dir = await sandbox()
    // A first-ever DSH start may not have created the home directory tree yet.
    const notesDir = join(dir, 'nested', 'home', 'sticky-notes')
    const result = await migrateNotes({ notesDir, readLegacy: async () => [legacyNote(0)], now: clock })
    expect(result.migrated).toBe(true)
    expect(await mdFiles(notesDir)).toEqual(['note-0.md'])
  })
})

/**
 * Regression for the 0.8.0 data-loss bug's SECOND half.
 *
 * 0.8.0 quarantined every legacy record as `<id>.json.bak.<stamp>` and then
 * seeded a welcome note into the "empty" wall. A user who ran that build has a
 * notes directory that looks already-migrated, so the corrected migration used
 * to decline to run and left their real notes stranded on disk forever.
 *
 * These tests pin the recovery: the seeded note is recognised, the quarantined
 * records are converted, and nothing the user wrote afterwards is overwritten.
 */
describe('recovery from the 0.8.0 broken migration', () => {
  const SEED_BODY = '随手记下一闪而过的灵感，或一件临时的工作。点右下角的 + 新建一张便签；按 ⌘/Ctrl + Enter 保存。'

  /** Build a fake legacy directory holding `<id>.json.bak.<stamp>` envelopes. */
  async function quarantine(root: string, records: Array<Record<string, unknown>>, stamp = '202611131136'): Promise<string> {
    const legacyDir = join(root, 'storages', 'skillre_sticky_wall', 'notes')
    await mkdir(legacyDir, { recursive: true })
    for (const record of records) {
      await writeFile(join(legacyDir, `${String(record['id'])}.json.bak.${stamp}`), JSON.stringify({ version: 1, record }), 'utf8')
    }
    return legacyDir
  }

  /** A notes directory in the exact state 0.8.0 left behind. */
  async function seededWall(root: string): Promise<string> {
    const notesDir = join(root, 'sticky-notes')
    await mkdir(notesDir, { recursive: true })
    await writeFile(
      join(notesDir, 'welcome.md'),
      `---
id: welcome
schema: 1
title: "便签墙"
color: yellow
tags: ["开始"]
pinned: true
width: md
---

${SEED_BODY}`,
      'utf8',
    )
    return notesDir
  }

  it('brings the quarantined notes back when only the seeded welcome note is present', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sw-recover-'))
    const notesDir = await seededWall(root)
    const legacyNotesDir = await quarantine(root, [
      { id: 'a1', title: 'Real one', body: 'first', tags: ['x'], color: 'blue', pinned: true, archived: false, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z', layout: { x: 10, y: 20, rotate: 1, width: 'lg' } },
      { id: 'a2', title: '', body: 'second', tags: [], color: 'green', pinned: false, archived: true, createdAt: '2026-01-03T00:00:00.000Z', updatedAt: '2026-01-04T00:00:00.000Z', layout: null },
    ])

    const result = await migrateNotes({ notesDir, readLegacy: async () => [], legacyNotesDir })
    expect(result.migrated).toBe(true)
    expect(result.reason).toBe('recovered-from-broken-migration')
    expect(result.count).toBe(2)

    const files = (await readdir(notesDir)).filter((name) => name.endsWith('.md')).sort()
    expect(files).toEqual(['a1.md', 'a2.md'])

    const first = parseNoteFile(await readFile(join(notesDir, 'a1.md'), 'utf8'), { fallbackId: 'a1', fallbackTime: '2026-01-01T00:00:00.000Z' }).note
    expect(first.title).toBe('Real one')
    expect(first.body).toBe('first')
    expect(first.color).toBe('blue')
    expect(first.pinned).toBe(true)
    expect(first.layout).toEqual({ x: 10, y: 20, rotate: 1, width: 'lg' })
  })

  it('removes the seeded welcome note once the real notes are back', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sw-recover-'))
    const notesDir = await seededWall(root)
    const legacyNotesDir = await quarantine(root, [{ id: 'only', title: 'T', body: 'b' }])

    await migrateNotes({ notesDir, readLegacy: async () => [], legacyNotesDir })
    const files = await readdir(notesDir)
    // The seed is gone so it cannot shadow a genuine `welcome` note.
    expect(files).not.toContain('welcome.md')
    expect(files).toContain('only.md')
  })

  it('never overwrites a note the user already has', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sw-recover-'))
    const notesDir = await seededWall(root)
    // The user wrote a note after upgrading; recovery must not clobber it.
    await writeFile(join(notesDir, 'kept.md'), '---\nid: kept\n---\n\nmine', 'utf8')
    const legacyNotesDir = await quarantine(root, [{ id: 'kept', title: 'Old', body: 'stale' }])

    await migrateNotes({ notesDir, readLegacy: async () => [], legacyNotesDir })
    const kept = parseNoteFile(await readFile(join(notesDir, 'kept.md'), 'utf8'), { fallbackId: 'kept', fallbackTime: '2026-01-01T00:00:00.000Z' }).note
    expect(kept.body).toBe('mine')
  })

  it('leaves a genuinely-migrated wall alone', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sw-recover-'))
    const notesDir = join(root, 'sticky-notes')
    await mkdir(notesDir, { recursive: true })
    // Two real notes: not the bug signature, so recovery must not run.
    await writeFile(join(notesDir, 'r1.md'), '---\nid: r1\n---\n\none', 'utf8')
    await writeFile(join(notesDir, 'r2.md'), '---\nid: r2\n---\n\ntwo', 'utf8')
    const legacyNotesDir = await quarantine(root, [{ id: 'x', body: 'should not appear' }])

    const result = await migrateNotes({ notesDir, readLegacy: async () => [], legacyNotesDir })
    expect(result.migrated).toBe(false)
    expect(result.reason).toBe('already-present')
    expect((await readdir(notesDir)).filter((n) => n.endsWith('.md')).sort()).toEqual(['r1.md', 'r2.md'])
  })

  it('prefers the newest quarantine stamp for a note', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sw-recover-'))
    const notesDir = await seededWall(root)
    const legacyNotesDir = await quarantine(root, [{ id: 'dup', title: 'Old', body: 'old body' }], '202611131136')
    await writeFile(
      join(legacyNotesDir, 'dup.json.bak.202611140900'),
      JSON.stringify({ version: 1, record: { id: 'dup', title: 'New', body: 'new body' } }),
      'utf8',
    )

    await migrateNotes({ notesDir, readLegacy: async () => [], legacyNotesDir })
    const note = parseNoteFile(await readFile(join(notesDir, 'dup.md'), 'utf8'), { fallbackId: 'dup', fallbackTime: '2026-01-01T00:00:00.000Z' }).note
    expect(note.body).toBe('new body')
  })
})

/**
 * The three defects that made the 0.8.0 recovery path either destroy data or
 * never run at all. Each one is silent: nothing throws, nothing logs, and the
 * user simply finds notes missing.
 */
describe('recovery cannot destroy or strand a wall', () => {
  const SEED = '随手记下一闪而过的灵感，或一件临时的工作。点右下角的 + 新建一张便签；按 ⌘/Ctrl + Enter 保存。'

  async function seeded(notesDir: string): Promise<void> {
    await mkdir(notesDir, { recursive: true })
    await writeFile(
      join(notesDir, 'welcome.md'),
      `---\nid: welcome\nschema: 1\ntitle: "便签墙"\ncolor: yellow\ntags: ["开始"]\npinned: true\nwidth: md\n---\n\n${SEED}`,
      'utf8',
    )
  }

  it('keeps the user\'s own `welcome` note instead of deleting it', async () => {
    // The loop used to skip any id whose file already existed, and the seed
    // occupied `welcome.md` — so the user's real note was never written, and the
    // unconditional cleanup then deleted the file that WAS there. The note was
    // destroyed by the function whose job is to rescue it.
    const root = await mkdtemp(join(tmpdir(), 'sw-welcome-'))
    const notesDir = join(root, 'sticky-notes')
    await seeded(notesDir)
    const legacyNotesDir = join(root, 'storages', 'skillre_sticky_wall', 'notes')
    await mkdir(legacyNotesDir, { recursive: true })
    await writeFile(
      join(legacyNotesDir, 'welcome.json.bak.202611131136'),
      JSON.stringify({ version: 1, record: { id: 'welcome', title: 'Real', body: 'USER REAL WELCOME TEXT', tags: [], color: 'pink', pinned: false, archived: false, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', layout: null } }),
      'utf8',
    )

    const result = await migrateNotes({ notesDir, readLegacy: async () => [], legacyNotesDir })
    expect(result.migrated).toBe(true)
    const note = parseNoteFile(await readFile(join(notesDir, 'welcome.md'), 'utf8'), { fallbackId: 'welcome', fallbackTime: '2026-01-01T00:00:00.000Z' }).note
    expect(note.body).toBe('USER REAL WELCOME TEXT')
  })

  it('leaves the directory empty after a failure so the next start retries', async () => {
    // Seeding the welcome note after a failed migration wrote a `.md` into the
    // directory, and `isAlreadyPresent` reads any `.md` as "already migrated" —
    // so one transient read error hid the user's whole 0.7.x wall forever.
    const root = await mkdtemp(join(tmpdir(), 'sw-retry-'))
    const notesDir = join(root, 'sticky-notes')
    let calls = 0
    const readLegacy = async (): Promise<Note[]> => {
      calls += 1
      if (calls === 1) throw new Error('transient storage fault')
      return [legacyNote(0, { body: 'recovered' })]
    }

    const first = await StickyWallStore.open({ notesDir, maxNotes: LIMITS.notes, seedWelcomeNote: true, readLegacy })
    expect((await first.list(true, 'pinned'))).toHaveLength(0)
    await first.close()
    expect((await readdir(notesDir)).filter((name) => name.endsWith('.md'))).toHaveLength(0)

    const second = await StickyWallStore.open({ notesDir, maxNotes: LIMITS.notes, seedWelcomeNote: true, readLegacy })
    expect(calls).toBe(2)
    expect((await second.list(true, 'pinned')).map((note) => note.body)).toContain('recovered')
    await second.close()
  })

  it('migrates a wall whose attributes the file format normalizes', async () => {
    // Tags are lowercased/truncated, titles sliced, CRLF folded on write while the
    // legacy reader passes them through — so comparing raw legacy against the
    // parsed file failed deterministically for ordinary walls, and the retry never
    // converged.
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    const legacy = [
      legacyNote(0, { title: 'x'.repeat(200), body: 'line one\r\nline two', tags: ['Work'] }),
      legacyNote(1, { tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] }),
    ]
    const result = await migrateNotes({ notesDir, readLegacy: async () => legacy, now: clock })
    expect(result).toMatchObject({ migrated: true, count: 2 })
    expect(await mdFiles(notesDir)).toEqual(['note-0.md', 'note-1.md'])
  })

  it('still rejects a note whose placement is corrupted by the round-trip', async () => {
    // A `NaN` coordinate serializes as `x: NaN` and parses back as 0 — real
    // corruption. Tolerating the documented normalizations must not blunt this.
    const dir = await sandbox()
    const notesDir = join(dir, 'sticky-notes')
    const legacy = [legacyNote(0, { layout: { x: Number.NaN, y: 0, rotate: 0, width: 'md' } })]
    const result = await migrateNotes({ notesDir, readLegacy: async () => legacy, now: clock })
    expect(result).toMatchObject({ migrated: false, reason: 'failed' })
  })
})
