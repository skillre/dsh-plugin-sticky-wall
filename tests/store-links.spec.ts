import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { StickyWallStore } from '../src/store.js'
import { LINKS_FILE_NAME, serializeLinksFile } from '../src/links.js'
import { serializeNoteFile } from '../src/frontmatter.js'
import { LIMITS, type Link, type Note } from '../src/types.js'

/**
 * Store-level association tests.
 *
 * `links.json` is a second file in the notes directory, so everything that
 * already makes notes trustworthy has to hold for it too: atomic writes, a
 * revision that notices outside edits, fail-soft reads and pruning when a note
 * disappears. These tests use a real temp directory for the same reason the
 * note-store suite does: none of that is observable through a fake.
 */

const created: string[] = []

async function notesDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'sticky-wall-links-'))
  created.push(dir)
  return dir
}

afterEach(async () => {
  for (const dir of created.splice(0)) await rm(dir, { recursive: true, force: true })
})

async function makeStore(dir?: string): Promise<StickyWallStore> {
  return StickyWallStore.open({
    notesDir: dir ?? (await notesDir()),
    maxNotes: LIMITS.notes,
    seedWelcomeNote: false,
  })
}

/** Read the raw associations file, the way a backup tool would. */
async function readLinksFile(dir: string): Promise<unknown> {
  return JSON.parse(await readFile(join(dir, LINKS_FILE_NAME), 'utf8'))
}

/** Replace the associations file directly, simulating a hand edit. */
async function writeLinksFile(dir: string, links: readonly Link[], version = 1): Promise<void> {
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, LINKS_FILE_NAME), `${JSON.stringify({ version, links }, null, 2)}\n`, 'utf8')
}

/** Write one valid note file without going through the store. */
async function writeNoteFile(dir: string, id: string, body = id): Promise<void> {
  const stamp = '2026-01-01T00:00:00.000Z'
  const note: Note = {
    id,
    title: '',
    body,
    tags: [],
    color: 'yellow',
    pinned: false,
    archived: false,
    createdAt: stamp,
    updatedAt: stamp,
    layout: null,
  }
  await writeFile(join(dir, `${id}.md`), serializeNoteFile(note), 'utf8')
}

describe('store links', () => {
  it('creates an association, persists it as links.json, and returns it in the snapshot', async () => {
    const dir = await notesDir()
    const store = await makeStore(dir)
    const first = await store.create({ body: 'first' })
    const second = await store.create({ body: 'second' })

    const link = await store.link(first.id, second.id, 'related')

    expect(link).toEqual({ from: first.id, to: second.id, label: 'related' })
    const snapshot = await store.snapshot()
    expect(snapshot.links).toEqual([link])
    expect(snapshot.linksError).toBeUndefined()
    expect(await readLinksFile(dir)).toEqual({
      version: 1,
      links: [{ from: first.id, to: second.id, label: 'related' }],
    })
    // Still a real file a backup can copy, and no note was touched.
    expect((await readdir(dir)).sort()).toEqual([`${first.id}.md`, `${second.id}.md`, LINKS_FILE_NAME].sort())
  })

  it('creates a note next to its anchor and writes the requested relations', async () => {
    const dir = await notesDir()
    const store = await makeStore(dir)
    const anchor = await store.create({ body: 'anchor' })
    const fresh = await store.create({ body: 'fresh' }, undefined, { links: [anchor.id] })

    // Near the anchor, not wherever the next free spot from the reserve is.
    expect(fresh.layout).not.toBeNull()
    expect(anchor.layout).not.toBeNull()
    expect(Math.hypot(fresh.layout!.x - anchor.layout!.x, fresh.layout!.y - anchor.layout!.y)).toBeLessThan(500)
    expect((await store.snapshot()).links).toEqual([{ from: fresh.id, to: anchor.id }])
    expect(await readLinksFile(dir)).toMatchObject({ version: 1, links: [{ from: fresh.id, to: anchor.id }] })
  })

  it('refuses create links with an unknown target and leaves no note behind', async () => {
    const store = await makeStore()
    const before = await store.list(true)
    await expect(store.create({ body: 'orphan' }, undefined, { links: ['absent'] })).rejects.toMatchObject({ code: 'not-found' })
    expect(await store.list(true)).toHaveLength(before.length)
    expect((await store.snapshot()).links).toEqual([])
  })

  it('rolls a create with links back when the relation file cannot be written', async () => {
    const dir = await notesDir()
    const store = await makeStore(dir)
    const anchor = await store.create({ body: 'anchor' })
    await writeFile(join(dir, LINKS_FILE_NAME), '{not json', 'utf8')
    const before = await store.list(true)

    await expect(store.create({ body: 'fresh' }, undefined, { links: [anchor.id] })).rejects.toMatchObject({ code: 'links-unreadable' })
    // The note is removed again; the bad file is untouched.
    expect(await store.list(true)).toHaveLength(before.length)
    expect(await readFile(join(dir, LINKS_FILE_NAME), 'utf8')).toBe('{not json')
  })

  it('arranges into related clusters when group is asked for', async () => {
    const store = await makeStore()
    const notes: Note[] = []
    for (let index = 0; index < 12; index += 1) notes.push(await store.create({ body: `note ${index}` }))
    const links: Link[] = Array.from({ length: 8 }, (_, index) => ({
      from: notes[index]!.id,
      to: notes[index + 1]!.id,
    }))
    for (const link of links) await store.link(link.from, link.to)

    await store.arrange()
    const plain = await store.list(true, 'pinned')
    await store.arrange({ group: true })
    const grouped = await store.list(true, 'pinned')
    const mean = (list: Note[]): number => {
      const byId = new Map(list.map((note) => [note.id, note]))
      let total = 0
      for (const link of links) {
        const a = byId.get(link.from)!
        const b = byId.get(link.to)!
        total += Math.hypot(a.layout!.x - b.layout!.x, a.layout!.y - b.layout!.y)
      }
      return total / links.length
    }
    expect(mean(grouped)).toBeLessThan(mean(plain))
    expect((await store.snapshot()).links).toHaveLength(links.length)
  })

  it('keeps the graph across a reopen', async () => {
    const dir = await notesDir()
    const firstStore = await makeStore(dir)
    const first = await firstStore.create({ body: 'first' })
    const second = await firstStore.create({ body: 'second' })
    const link = await firstStore.link(first.id, second.id)
    await firstStore.close()

    const secondStore = await makeStore(dir)
    const snapshot = await secondStore.snapshot(true, 'pinned')
    expect(snapshot.links).toEqual([link])
    expect(snapshot.notes).toHaveLength(2)
  })

  it('is idempotent, keeps the authored direction, and only rewrites when the label changes', async () => {
    const dir = await notesDir()
    const store = await makeStore(dir)
    const first = await store.create({ body: 'first' })
    const second = await store.create({ body: 'second' })

    const created = await store.link(second.id, first.id)
    const bytes = await readFile(join(dir, LINKS_FILE_NAME), 'utf8')
    expect(await store.link(second.id, first.id)).toEqual(created)
    expect(await readFile(join(dir, LINKS_FILE_NAME), 'utf8')).toBe(bytes)

    // The same pair from the other end updates the existing edge rather than
    // adding a second one; the direction it was created with is preserved.
    const labeled = await store.link(first.id, second.id, '  related   notes ')
    expect(labeled).toEqual({ from: second.id, to: first.id, label: 'related notes' })
    expect((await store.snapshot()).links).toHaveLength(1)
  })

  it('clears a label with an explicit empty string, but leaves it alone when omitted', async () => {
    const store = await makeStore()
    const first = await store.create({ body: 'first' })
    const second = await store.create({ body: 'second' })
    await store.link(first.id, second.id, 'label')

    expect(await store.link(first.id, second.id)).toEqual({ from: first.id, to: second.id, label: 'label' })
    expect(await store.link(first.id, second.id, '   ')).toEqual({ from: first.id, to: second.id })
  })

  it('rejects a self-link, a missing endpoint and an id that could not be a note', async () => {
    const store = await makeStore()
    const note = await store.create({ body: 'only' })
    await expect(store.link(note.id, note.id)).rejects.toMatchObject({ code: 'link-self' })
    await expect(store.link(note.id, 'absent')).rejects.toMatchObject({ code: 'not-found' })
    await expect(store.link('../escape', note.id)).rejects.toMatchObject({ code: 'invalid-ids' })
  })

  it('unlinks once and then reports nothing to remove', async () => {
    const store = await makeStore()
    const first = await store.create({ body: 'first' })
    const second = await store.create({ body: 'second' })
    await store.link(first.id, second.id)

    expect(await store.unlink(first.id, second.id)).toBe(true)
    expect(await store.unlink(first.id, second.id)).toBe(false)
    expect((await store.snapshot()).links).toEqual([])
  })

  it('does not write a .md file, bump updatedAt, or change the store note count when linking', async () => {
    const dir = await notesDir()
    const store = await makeStore(dir)
    const first = await store.create({ body: 'first' })
    const second = await store.create({ body: 'second' })
    const firstPath = store.pathOf(first.id)
    const before = await readFile(firstPath, 'utf8')
    const mdBefore = (await readdir(dir)).filter((name) => name.endsWith('.md')).sort()

    await store.link(first.id, second.id)

    expect(await readFile(firstPath, 'utf8')).toBe(before)
    expect((await store.read(first.id))?.updatedAt).toBe(first.updatedAt)
    expect((await readdir(dir)).filter((name) => name.endsWith('.md')).sort()).toEqual(mdBefore)
    expect(await store.list(true)).toHaveLength(2)
  })

  it('keeps an archived endpoint in the graph but out of the default notes list', async () => {
    const store = await makeStore()
    const live = await store.create({ body: 'live' })
    const archived = await store.create({ body: 'archived' })
    const link = await store.link(live.id, archived.id)
    await store.setArchived([archived.id], true)

    const snapshot = await store.snapshot(false, 'pinned')
    expect(snapshot.notes.map((note) => note.id)).toEqual([live.id])
    expect(snapshot.links).toEqual([link])
  })

  it('filters an edge whose note was deleted outside the store, without rewriting the file', async () => {
    const dir = await notesDir()
    const store = await makeStore(dir)
    const first = await store.create({ body: 'first' })
    const second = await store.create({ body: 'second' })
    await store.link(first.id, second.id)
    const bytes = await readFile(join(dir, LINKS_FILE_NAME), 'utf8')

    await rm(store.pathOf(second.id))

    const snapshot = await store.snapshot()
    expect(snapshot.links).toEqual([])
    expect(snapshot.counts.total).toBe(1)
    // A read must stay a read: the edge is filtered, not deleted.
    expect(await readFile(join(dir, LINKS_FILE_NAME), 'utf8')).toBe(bytes)
  })

  it('prunes associations when a note is permanently deleted', async () => {
    const dir = await notesDir()
    const store = await makeStore(dir)
    const first = await store.create({ body: 'first' })
    const middle = await store.create({ body: 'middle' })
    const last = await store.create({ body: 'last' })
    await store.link(first.id, middle.id)
    await store.link(middle.id, last.id)

    await store.remove([middle.id])

    expect(await readLinksFile(dir)).toEqual({ version: 1, links: [] })
    expect((await store.snapshot()).links).toEqual([])
  })

  it('prunes associations when the archive is cleared', async () => {
    const dir = await notesDir()
    const store = await makeStore(dir)
    const first = await store.create({ body: 'first' })
    const archived = await store.create({ body: 'archived' })
    await store.link(first.id, archived.id)
    await store.setArchived([archived.id], true)

    await store.clearArchived()

    expect(await readLinksFile(dir)).toEqual({ version: 1, links: [] })
    expect((await store.snapshot()).links).toEqual([])
  })

  it('does not create links.json just because a note was deleted', async () => {
    const dir = await notesDir()
    const store = await makeStore(dir)
    const note = await store.create({ body: 'only' })
    await store.remove([note.id])
    expect((await readdir(dir)).sort()).toEqual([])
  })

  it('reflects external edits to links.json in the revision and the snapshot', async () => {
    const dir = await notesDir()
    const store = await makeStore(dir)
    const first = await store.create({ body: 'first' })
    const second = await store.create({ body: 'second' })
    const before = await store.revision()

    const link = await store.link(first.id, second.id)
    const afterLink = await store.revision()
    expect(afterLink).not.toBe(before)
    expect(afterLink).toBe(await store.revision())

    // A hand edit must be visible on the next poll, exactly like a note edit.
    // The label makes the file a different size as well, so the fingerprint
    // cannot accidentally stay equal on a coarse-grained timestamp.
    await writeLinksFile(dir, [{ from: second.id, to: first.id, label: 'edited' }])
    const afterEdit = await store.revision()
    expect(afterEdit).not.toBe(afterLink)
    expect((await store.snapshot()).links).toEqual([{ from: second.id, to: first.id, label: 'edited' }])
    expect(link.from).toBe(first.id)
  })

  it('keeps a snapshot revision equal to the poll revision it describes', async () => {
    const store = await makeStore()
    const first = await store.create({ body: 'first' })
    const second = await store.create({ body: 'second' })
    await store.link(first.id, second.id)
    const snapshot = await store.snapshot()
    expect(snapshot.revision).toBe(await store.revision())
  })

  it('returns the incident edges and neighbour notes for one note', async () => {
    const store = await makeStore()
    const first = await store.create({ body: '# First' })
    const second = await store.create({ body: 'second' })
    const third = await store.create({ body: 'third' })
    await store.link(first.id, second.id)
    await store.link(third.id, first.id)
    await store.link(second.id, third.id)

    expect(await store.linksOf()).toHaveLength(3)
    expect(await store.linksOf(first.id)).toHaveLength(2)
    expect((await store.neighboursOf(first.id)).map((note) => note.id)).toEqual(
      [second.id, third.id].sort(),
    )
    expect(await store.neighboursOf('absent')).toEqual([])
    expect(await store.neighboursOf('../escape')).toEqual([])
  })

  it('does not treat links.json as a note', async () => {
    const dir = await notesDir()
    await writeNoteFile(dir, 'a', 'a note')
    await writeLinksFile(dir, [])
    const store = await makeStore(dir)

    const snapshot = await store.snapshot(true, 'pinned')
    expect(snapshot.notes.map((note) => note.id)).toEqual(['a'])
    expect(snapshot.counts).toEqual({ total: 1, live: 1, archived: 0 })
    expect(snapshot.links).toEqual([])
  })

  it('reads a malformed file as an incomplete graph and refuses to overwrite it', async () => {
    const dir = await notesDir()
    const store = await makeStore(dir)
    const first = await store.create({ body: 'first' })
    const second = await store.create({ body: 'second' })
    await writeLinksFile(dir, [{ from: first.id, to: second.id }, { from: 'bad id', to: second.id }])
    const bytes = await readFile(join(dir, LINKS_FILE_NAME), 'utf8')

    const snapshot = await store.snapshot()
    // The usable edge is kept; the bad entry is what makes the graph incomplete.
    expect(snapshot.links).toEqual([{ from: first.id, to: second.id }])
    expect(snapshot.linksError).toBe('malformed')

    await expect(store.link(first.id, second.id, 'x')).rejects.toMatchObject({ code: 'links-unreadable' })
    await expect(store.unlink(first.id, second.id)).rejects.toMatchObject({ code: 'links-unreadable' })
    expect(await readFile(join(dir, LINKS_FILE_NAME), 'utf8')).toBe(bytes)
  })

  it('does not interpret or overwrite a newer links schema', async () => {
    const dir = await notesDir()
    const store = await makeStore(dir)
    const first = await store.create({ body: 'first' })
    const second = await store.create({ body: 'second' })
    await writeLinksFile(dir, [{ from: first.id, to: second.id }], 2)
    const bytes = await readFile(join(dir, LINKS_FILE_NAME), 'utf8')

    const snapshot = await store.snapshot()
    expect(snapshot.links).toEqual([])
    expect(snapshot.linksError).toBe('newer-version')

    await expect(store.link(first.id, second.id)).rejects.toMatchObject({ code: 'links-unreadable' })
    expect(await readFile(join(dir, LINKS_FILE_NAME), 'utf8')).toBe(bytes)
  })

  it('refuses an oversized links file without reading it', async () => {
    const dir = await notesDir()
    const store = await makeStore(dir)
    const first = await store.create({ body: 'first' })
    const second = await store.create({ body: 'second' })
    await writeFile(join(dir, LINKS_FILE_NAME), 'x'.repeat(LIMITS.linksFileBytes + 1), 'utf8')

    const snapshot = await store.snapshot()
    expect(snapshot.links).toEqual([])
    expect(snapshot.linksError).toBe('oversized')
    await expect(store.link(first.id, second.id)).rejects.toMatchObject({ code: 'links-unreadable' })
  })

  it('serialises concurrent link writes instead of losing one', async () => {
    const store = await makeStore()
    const first = await store.create({ body: 'first' })
    const second = await store.create({ body: 'second' })
    const third = await store.create({ body: 'third' })

    await Promise.all([store.link(first.id, second.id), store.link(first.id, third.id)])

    expect(await store.linksOf()).toHaveLength(2)
    expect((await store.snapshot()).links).toHaveLength(2)
  })

  it('reports too-many when the file holds more edges than the wall supports', async () => {
    const dir = await notesDir()
    const ids = Array.from({ length: 65 }, (_, index) => `n${String(index)}`)
    for (const id of ids) await writeNoteFile(dir, id)
    // One past the cap: a read must still answer, but it must say the graph it
    // returned is truncated rather than pretend 2001 edges fit.
    await writeLinksFile(dir, pairEdges(ids, LIMITS.links + 1))
    const store = await makeStore(dir)

    const snapshot = await store.snapshot()
    expect(snapshot.links).toHaveLength(LIMITS.links)
    expect(snapshot.linksError).toBe('too-many')
  })

  it('caps the graph at the documented wall limit instead of handing out an unbounded list', async () => {
    const dir = await notesDir()
    const ids = Array.from({ length: 66 }, (_, index) => `n${String(index)}`)
    for (const id of ids) await writeNoteFile(dir, id)
    // 2000 edges among the first 65 notes: the wall is at its limit, and the
    // 66th note is a valid new endpoint, so only the total cap can reject.
    const links = pairEdges(ids.slice(0, 65), LIMITS.links)
    expect(links).toHaveLength(LIMITS.links)
    await writeLinksFile(dir, links)
    const store = await makeStore(dir)

    const snapshot = await store.snapshot()
    expect(snapshot.links).toHaveLength(LIMITS.links)
    // The graph is inside the per-note cap? Every one of the 65 notes has 64
    // incident edges, so a new pair must fail on the TOTAL cap first.
    await expect(store.link(ids[0]!, ids[65]!)).rejects.toMatchObject({ code: 'link-limit', details: { kind: 'links' } })
  })

  it('enforces the per-note degree cap', async () => {
    const dir = await notesDir()
    const hub = 'hub'
    const ids = Array.from({ length: LIMITS.linksPerNote + 2 }, (_, index) => `n${String(index)}`)
    for (const id of [hub, ...ids]) await writeNoteFile(dir, id)
    await writeLinksFile(dir, ids.slice(0, LIMITS.linksPerNote).map((to) => ({ from: hub, to })))
    const store = await makeStore(dir)

    await expect(store.link(hub, ids[LIMITS.linksPerNote]!)).rejects.toMatchObject({
      code: 'link-limit',
      details: { kind: 'linksPerNote', id: hub },
    })
    // The graph on disk was not rewritten by a rejected link.
    expect(await readLinksFile(dir)).toMatchObject({ version: 1 })
    expect((await store.snapshot()).links).toHaveLength(LIMITS.linksPerNote)
  })
})

/** The first `limit` pairs of a complete graph over `ids`, in a stable order. */
function pairEdges(ids: readonly string[], limit: number): Link[] {
  const links: Link[] = []
  for (let left = 0; left < ids.length && links.length < limit; left += 1) {
    for (let right = left + 1; right < ids.length && links.length < limit; right += 1) {
      links.push({ from: ids[left]!, to: ids[right]! })
    }
  }
  return links
}
