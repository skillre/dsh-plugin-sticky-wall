import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { serializeNoteFile } from '../src/frontmatter.js'

/**
 * Regression tests for the multi-note write paths.
 *
 * A tidy, a batch archive or a clear-archive reads the wall once and then writes
 * or deletes several files. Writing each one from that up-front snapshot would
 * revert a body an external editor saved in between, so each path re-reads the
 * note immediately before touching it. These tests inject that external write at
 * exactly the right moment: they wrap the real `readFile` and, on the second read
 * of the target file, save a new body first. Without the re-read the store writes
 * the stale snapshot body and the assertion fails.
 *
 * This lives in its own file because the `node:fs/promises` module wrapper is
 * global to the file's module graph; the ordinary store tests should exercise the
 * real module untouched.
 */

/** Read counter per absolute path, reset per scenario. */
const reads = new Map<string, number>()

/** Optional hook run before the wrapped `readFile` returns. */
const hook: { onRead: ((path: string, count: number) => Promise<void>) | undefined } = { onRead: undefined }

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  const realReadFile = actual.readFile as unknown as (path: string, options?: string) => Promise<string>
  return {
    ...actual,
    readFile: (async (path: string, options?: string) => {
      const count = (reads.get(path) ?? 0) + 1
      reads.set(path, count)
      if (hook.onRead !== undefined) await hook.onRead(path, count)
      return realReadFile(path, options)
    }) as unknown as typeof actual.readFile,
  }
})

const { StickyWallStore } = await import('../src/store.js')

const created: string[] = []

async function notesDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'sticky-wall-race-'))
  created.push(dir)
  return dir
}

afterEach(async () => {
  hook.onRead = undefined
  reads.clear()
  for (const dir of created.splice(0)) await rm(dir, { recursive: true, force: true })
})

/** Open an empty store without the welcome seed. */
async function makeStore() {
  return StickyWallStore.open({ notesDir: await notesDir(), maxNotes: 400, seedWelcomeNote: false })
}

describe('sticky-wall store external writes during a multi-note operation', () => {
  it('tidy preserves a body saved between its snapshot and its per-note write', async () => {
    const store = await makeStore()
    // An explicit out-of-the-way placement guarantees the tidy REALLY moves this
    // card, so the per-note write (and its re-read) actually happens.
    const note = await store.create({ body: '原正文', layout: { x: 9000, y: 9000, rotate: 0, width: 'md' } })
    const file = store.pathOf(note.id)
    const reedited = serializeNoteFile({ ...note, body: '外部新正文' })
    reads.clear()
    hook.onRead = async (path, count) => {
      // Read #1 is the wall snapshot; read #2 is the one immediately before the
      // note's own write. Save an external body just before that re-read.
      if (path === file && count === 2) {
        hook.onRead = undefined
        await writeFile(file, reedited, 'utf8')
      }
    }
    const changed = await store.arrange()
    expect(changed).toHaveLength(1)
    // The note that was written carries the external body, not the snapshot's.
    expect(changed[0]?.body).toBe('外部新正文')
    expect((await store.read(note.id))?.body).toBe('外部新正文')
  })

  it('a batch archive preserves a body saved since the batch was validated', async () => {
    const store = await makeStore()
    const note = await store.create({ body: '原正文' })
    const file = store.pathOf(note.id)
    const reedited = serializeNoteFile({ ...note, body: '批量期间的外部正文' })
    reads.clear()
    hook.onRead = async (path, count) => {
      // Read #1 is the batch's initial wall read; read #2 is the re-read before
      // this note's write.
      if (path === file && count === 2) {
        hook.onRead = undefined
        await writeFile(file, reedited, 'utf8')
      }
    }
    const changed = await store.setArchived([note.id], true)
    expect(changed).toHaveLength(1)
    expect(changed[0]?.archived).toBe(true)
    expect(changed[0]?.body).toBe('批量期间的外部正文')
    const after = await store.read(note.id)
    expect(after?.archived).toBe(true)
    expect(after?.body).toBe('批量期间的外部正文')
  })

  it('clear-archived keeps a note that was unarchived after the sweep listed it', async () => {
    const store = await makeStore()
    const note = await store.create({ body: '先归档，后被外部恢复' })
    await store.setArchived([note.id], true)
    const file = store.pathOf(note.id)
    const unarchived = serializeNoteFile({ ...note, archived: false })
    reads.clear()
    hook.onRead = async (path, count) => {
      // Read #1 is the sweep's listing; read #2 is the check right before the
      // delete. An external unarchive must win: the note is no longer archived,
      // so deleting it would be data loss.
      if (path === file && count === 2) {
        hook.onRead = undefined
        await writeFile(file, unarchived, 'utf8')
      }
    }
    await expect(store.clearArchived()).resolves.toEqual([])
    const after = await store.read(note.id)
    expect(after).not.toBeNull()
    expect(after?.archived).toBe(false)
    // The file itself is still there, not just an in-memory record.
    expect(await readFile(file, 'utf8')).toContain('先归档，后被外部恢复')
  })
})
