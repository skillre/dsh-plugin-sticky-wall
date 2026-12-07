/**
 * Durable note store over the real `.md` files under the notes directory.
 *
 * The Host owns all data: the Client renders snapshots and submits intents, and
 * every write goes through {@link StickyWallStore} — validate, persist, then
 * hand back the changed records.
 *
 * 0.8.0 moved the notes off the storage domain and onto plain files the user can
 * open in any editor: one `.md` per note, frontmatter for the attributes, the
 * body being the note text itself. That shape is why this store looks the way it
 * does:
 *
 * - **The directory is the only source of truth.** There is no note cache: every
 *   read — the wall snapshot, one note, the counts, the poll — goes to the files
 *   on disk. A note edited in an external editor, by another tool, or by a second
 *   DSH window is therefore visible on the very next read. The previous build
 *   loaded the directory once at `open()` and served an authoritative in-memory
 *   copy, so a file changed behind its back stayed invisible until a restart —
 *   the bug that made a hand-edited title appear to be lost.
 * - **Reads are transient.** A read parses the files it needs and retains
 *   nothing: a wall of hundreds of notes no longer pins every body in the Host
 *   process for the plugin's lifetime. The poll (`revision`) only stats the
 *   directory — it never reads a body.
 * - **Writes go to disk atomically.** A mutation reads the note it is about to
 *   change from disk first, so it applies OVER an external edit instead of
 *   rewriting a stale copy. The bytes then go to a sibling temp file that is
 *   `rename`d over the target: within one directory that is atomic, so a reader —
 *   or a crash — sees either the old note or the new one, never a half-written
 *   file.
 * - **Every mutation is serialised** on one chain, so a check-then-write pair —
 *   the `maxNotes` count followed by the write — cannot interleave with another
 *   request. This does not make cross-PROCESS writes safe: two DSH instances on
 *   one directory are still last-writer-wins per note (see README).
 * - **One unreadable file never takes the wall down.** A file that is too large,
 *   misnamed or carries a broken frontmatter block is skipped, or degraded to a
 *   note with `metaError`, but never thrown away.
 *
 * The revision is consequently a FINGERPRINT of the directory — each note file's
 * name, size and timestamps, plus the association file's — not a write counter. It changes when a file is
 * written, edited, renamed or removed, whether through this store or not; the
 * Client only needs to know "is this the same wall I already have?".
 */

import { lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { arrangeLayouts, clampLayout, findFreeLayout, footprintOf, layoutOf, normalizeReserve, normalizeWidth, sameLayout } from './layout.js'
import { fileNameOf, idOfFile, isNoteId, parseNoteFile, serializeNoteFile } from './frontmatter.js'
import { LINKS_FILE_NAME, edgeKey, normalizeLink, parseLinksFile, pruneLinks, serializeLinksFile, type LinksFileError } from './links.js'
import { migrateNotes } from './migrate.js'
import {
  CENTRE_RESERVE,
  COLORS,
  LIMITS,
  type CentreReserve,
  type Link,
  type Note,
  type NoteColor,
  type NoteInput,
  type NoteLayout,
  type NotePatch,
  type NoteSort,
  type WallCounts,
} from './types.js'

/** Failure carrying a stable code the transport maps onto the RPC envelope. */
export class WallError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message)
    this.name = 'WallError'
  }
}

/**
 * The legacy storage-domain table face, kept only so the one-time migration can
 * read what a 0.7.x install left behind.
 *
 * The store itself no longer touches a domain: the caller opens the legacy
 * domain, drains its `notes` table into `Note[]`, and hands that array to
 * `open()` as `readLegacy`. Mirroring the two-method shape here means the Host
 * entry does not have to re-declare it, and keeps the old file's public surface
 * importable while the migration exists.
 */
export interface DomainTable {
  get(key: string): unknown
  entries(): Iterable<[string, unknown]>
  keys(): Iterable<string>
  readonly size: number
  put(key: string, value: Note): Promise<void>
  update(key: string, transform: (value: Note) => Note): Promise<Note>
  delete(key: string): Promise<boolean>
}

/** The opened-domain handle a legacy migration reads through. */
export interface DomainHandle {
  table(name: string): DomainTable
  close(): Promise<void>
}

/** Everything `open()` needs to build a store. */
export interface StoreOptions {
  /** Directory holding one `.md` per note; created recursively when absent. */
  notesDir: string
  /** Reject a write that would take the live (non-archived) note count past this. */
  maxNotes: number
  /** Write the built-in welcome note when the wall is empty. */
  seedWelcomeNote: boolean
  /**
   * Reader for the legacy storage-domain notes.
   *
   * When present, `open()` runs the one-time migration BEFORE scanning the
   * directory. Leave it out and the store opens whatever `.md` files are there
   * and nothing else — which is what the tests and any non-DSH caller want.
   */
  readLegacy?: (() => Promise<Note[]>) | undefined
  /**
   * Where a broken 0.8.0 run quarantined the legacy records.
   *
   * Passed through to the migration so it can recover a wall that build left
   * looking empty. Omit it when the caller has no legacy medium at all.
   */
  legacyNotesDir?: string | undefined
  /** Injectable clock; tests use a stepping clock so timestamps are distinct. */
  now?: (() => Date) | undefined
  /** Sink for non-fatal problems (an oversized or unreadable note file). */
  log?: ((message: string) => void) | undefined
}

/**
 * Why the wall's association file could not be read completely.
 *
 * `malformed` / `newer-version` come from the format module; the rest are
 * storage-level problems the parser never sees. The Client only needs a stable
 * token (it shows a generic "relations could not be read" notice), and the Host
 * log carries the detail. A missing file is NOT a problem: an empty graph.
 */
export type LinksProblem = LinksFileError | 'oversized' | 'unreadable' | 'too-many'

/**
 * The projection a read returns: the notes the caller asked for, the whole-wall
 * counts, and the directory fingerprint they were read at.
 *
 * `counts` is computed over EVERY note, not over `notes`: the default snapshot
 * omits archived notes, so a count derived from the returned array would always
 * report zero archived. `links` is the wall's whole association graph, pruned to
 * the notes that still exist, and `linksError` is present only when the file
 * could not be read completely.
 */
export interface StoreSnapshot {
  notes: Note[]
  counts: WallCounts
  /** The wall's association graph; archived endpoints are kept. */
  links: Link[]
  /** Why the links file was incomplete, when it was. */
  linksError?: LinksProblem | undefined
  revision: number
}

/** One note file discovered by a directory scan; no file content is read yet. */
interface ScannedFile {
  /** Identity: the basename without `.md`. */
  id: string
  /** Absolute path. */
  path: string
  /** Basename, used for the deterministic fingerprint ordering. */
  name: string
  /** Bytes on disk, so an oversized file is refused before it is opened. */
  size: number
  mtimeMs: number
  ctimeMs: number
  ino: number
  mtime: Date
}

/**
 * How many note files one read may have open at a time.
 *
 * A full-wall read issues one `readFile` per note. `Promise.all` on a wall of a
 * few hundred notes would queue them all on libuv at once for no gain, so reads
 * are bounded: enough parallelism to hide latency, not enough to exhaust the
 * process's file handles.
 */
const READ_CONCURRENCY = 32

/** Same bound for the per-file `stat` calls a scan makes. */
const SCAN_CONCURRENCY = 32

/**
 * How many distinct file problems are remembered for log de-duplication.
 *
 * Reads now happen on every request, so an unreadable file would otherwise log
 * the same line on every poll. The set is bounded and holds only short keys
 * (never note content); clearing it at the cap can at worst repeat a log line
 * once in a while.
 */
const REPORTED_LIMIT = 256

/** Normalize one tag: trim, lowercase, collapse inner whitespace, bound length. */
function normalizeTag(raw: unknown): string {
  const value = String(raw ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
  return value.slice(0, LIMITS.tag)
}

/** Normalize a submitted tag list: drop empties, deduplicate, cap the count. */
function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  for (const entry of raw) {
    const tag = normalizeTag(entry)
    if (tag === '' || seen.has(tag)) continue
    seen.add(tag)
    if (seen.size >= LIMITS.tags) break
  }
  return [...seen]
}

/**
 * The stored body for a submitted string.
 *
 * Line endings are normalized, and NOTHING ELSE is touched — in particular the
 * body is never trimmed. The card-height estimate walks this text line by line
 * and the file round-trip has to give back exactly what was written, so a stray
 * `.trim()` here would change every card's geometry and silently eat the blank
 * lines a user indented with.
 */
function readBody(raw: unknown): string {
  return String(raw ?? '').replace(/\r\n?/g, '\n')
}

/** Validate the body length against {@link LIMITS.body}. */
function assertBodyLength(value: string): void {
  if (value.length > LIMITS.body) throw new WallError('body-too-long', `A note is limited to ${LIMITS.body} characters.`, { limit: LIMITS.body, length: value.length })
}

/**
 * Validate a body for CREATE, where a note must actually say something.
 *
 * Emptiness is judged on the trimmed text so a note of three spaces is still
 * refused, but the STORED value keeps every character the caller sent.
 */
function normalizeBody(raw: unknown): string {
  const value = readBody(raw)
  if (value.trim() === '') throw new WallError('empty-body', 'A note needs some text.')
  assertBodyLength(value)
  return value
}

/**
 * Validate a body for an UPDATE.
 *
 * An existing note may be saved EMPTY. Deleting the last character of a note is
 * a legitimate edit — the user is clearing the card to retype it, or keeping a
 * card as a title only — and refusing it left the editor unable to save at all,
 * with the old text still on disk. Length is still capped.
 *
 * `previousLength` lets a note that is ALREADY over the cap be shortened. Such a
 * note can exist: a hand-written file is read by its byte size, and a body under
 * that limit can still exceed {@link LIMITS.body}. Rejecting every edit to it
 * left the note permanently stuck, since the only way back under the cap is to
 * delete characters — which is an update carrying an over-limit body until the
 * writer gets there. Growth is still refused.
 */
function normalizeBodyForUpdate(raw: unknown, previousLength = 0): string {
  const value = readBody(raw)
  if (value.length > LIMITS.body && value.length >= previousLength) {
    assertBodyLength(value)
  }
  return value
}

/** Validate and trim a title; an absent title is the empty string. */
function normalizeTitle(raw: unknown): string {
  const value = String(raw ?? '').replace(/\r\n?/g, ' ').trim()
  if (value.length > LIMITS.title) throw new WallError('title-too-long', `A note title is limited to ${LIMITS.title} characters.`, { limit: LIMITS.title, length: value.length })
  return value
}

/** Accept only a declared pastel key. */
function normalizeColor(raw: unknown): NoteColor {
  const value = String(raw ?? '')
  const match = COLORS.find((color) => color === value)
  if (match === undefined) throw new WallError('invalid-color', `Unknown note color ${JSON.stringify(value)}.`, { colors: [...COLORS] })
  return match
}

/** Validate and clamp a submitted placement; `null` clears it back to derived. */
function normalizeLayout(raw: unknown): NoteLayout | null {
  if (raw === null || raw === undefined) return null
  if (typeof raw !== 'object') throw new WallError('invalid-layout', 'A note placement must be an object.')
  const value = raw as Record<string, unknown>
  const x = Number(value.x)
  const y = Number(value.y)
  const rotate = Number(value.rotate ?? 0)
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(rotate)) {
    throw new WallError('invalid-layout', 'A note placement needs finite x, y and rotate values.')
  }
  return clampLayout({ x, y, rotate, width: normalizeWidth(value.width) })
}

/**
 * Reject ids that cannot name a note file before anything is touched.
 *
 * The id is a BASENAME, so this is also the path-traversal guard: `../x` must
 * never reach `pathOf`.
 */
function assertIds(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new WallError('invalid-ids', 'Select at least one note.')
  if (raw.length > LIMITS.bulk) throw new WallError('too-many-ids', `At most ${LIMITS.bulk} notes per request.`, { limit: LIMITS.bulk })
  const ids = [...new Set(raw.map((id) => String(id ?? '')))]
  if (ids.some((id) => !isNoteId(id))) throw new WallError('invalid-ids', 'One of the selected note ids is invalid.')
  return ids
}

/**
 * One note's sort weight: pinned first, then the requested ordering, with the
 * id as a final tiebreaker so two notes written in the same millisecond still
 * render in a stable order.
 */
function compareNotes(sort: NoteSort) {
  return (left: Note, right: Note): number => {
    if (left.pinned !== right.pinned) return left.pinned ? -1 : 1
    if (sort === 'created') {
      return right.createdAt.localeCompare(left.createdAt) || right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id)
    }
    return right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id)
  }
}

/** The whole-wall counts, computed over every parsed note. */
function countsOf(notes: readonly Note[]): WallCounts {
  let archived = 0
  for (const note of notes) if (note.archived) archived += 1
  return { total: notes.length, live: notes.length - archived, archived }
}

/** Select and order the notes one caller asked for. */
function project(notes: readonly Note[], includeArchived: boolean, sort: NoteSort): Note[] {
  return notes.filter((note) => includeArchived || !note.archived).sort(compareNotes(sort))
}

/** A bounded-concurrency map, for the per-file reads and stats. */
async function mapLimit<T, R>(items: readonly T[], limit: number, run: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  if (items.length === 0) return results
  let next = 0
  const workers = Math.max(1, Math.min(limit, items.length))
  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (;;) {
        const index = next
        next += 1
        if (index >= items.length) return
        results[index] = await run(items[index]!, index)
      }
    }),
  )
  return results
}

/** Stable text for a caught non-Error, for log lines. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Whether a file error just means the path is not there any more. */
function isGoneError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/**
 * The directory fingerprint behind {@link StickyWallStore.revision}.
 *
 * It covers everything a read can observe from the directory listing alone: the
 * set of note files, each one's byte size and its mtime/ctime, plus the inode so
 * an atomic rewrite (temp file renamed over the target) is seen even on a
 * coarse-grained clock. FNV-1a is deliberate: it is a few lines, has no
 * dependency, and only has to be cheap and stable within one process. A
 * collision would mean a client misses one refresh, not that data is lost.
 *
 * The files arrive sorted by name, so the same directory always hashes to the
 * same number.
 *
 * The limitation is deliberate: metadata is all the poll may read. A filesystem
 * that records timestamps only at coarse granularity can therefore hide two
 * same-size edits made within one tick — the next change to any note file
 * reveals the wall again. Reading every body on every poll would defeat the
 * point of the poll.
 */
function fingerprintOf(files: readonly ScannedFile[]): number {
  let hash = 2166136261
  for (const file of files) {
    const line = `${file.name}\u0000${String(file.size)}\u0000${String(file.mtimeMs)}\u0000${String(file.ctimeMs)}\u0000${String(file.ino)}`
    for (let index = 0; index < line.length; index += 1) {
      hash ^= line.charCodeAt(index)
      hash = Math.imul(hash, 16777619)
    }
  }
  // The Client treats a non-positive revision as "the Host could not answer",
  // so the fingerprint is never handed out as zero.
  return hash >>> 0 || 1
}

/** Code-unit file-name order; the fingerprint must not depend on the locale. */
function compareFileName(left: ScannedFile, right: ScannedFile): number {
  return left.name < right.name ? -1 : left.name > right.name ? 1 : 0
}

/**
 * The wall fingerprint: every note file PLUS the association file.
 *
 * The links file is wall state the Client renders, so an edit to it — through
 * this store, a text editor or another window — must be visible on the next
 * poll. It is merged into the same fingerprint rather than tracked as a second
 * number so `snapshot()` and `revision()` can never disagree about what version
 * of the wall they describe.
 */
function fingerprintOfWall(files: readonly ScannedFile[], linksFile: ScannedFile | null): number {
  if (linksFile === null) return fingerprintOf(files)
  return fingerprintOf([...files, linksFile].sort(compareFileName))
}

/** The store facade the Host endpoint and the agent tool share. */
export class StickyWallStore {
  /** Absolute directory the notes live in. */
  readonly notesDir: string
  private readonly maxNotes: number
  private readonly now: () => Date
  private readonly log: (message: string) => void
  private closed = false
  /** File problems already logged, so a per-request read does not spam the log. */
  private readonly reported = new Set<string>()
  /**
   * Store-level mutation chain.
   *
   * A read-then-write pair (the `maxNotes` check followed by the file write) is
   * two steps, and two concurrent creates at the boundary would both read the
   * pre-write state and both succeed. Every mutation therefore runs on this
   * chain, so each check and its write are one indivisible step.
   *
   * Reads are NOT on the chain: they only observe, and an atomic write means a
   * reader sees either the old file or the new one.
   */
  private chain: Promise<unknown> = Promise.resolve()

  private constructor(options: StoreOptions) {
    this.notesDir = resolve(options.notesDir)
    this.maxNotes = options.maxNotes
    this.now = options.now ?? (() => new Date())
    this.log = options.log ?? (() => {})
  }

  /**
   * Open the notes directory.
   *
   * Order matters: the one-time migration runs BEFORE the directory is created,
   * because the migration publishes its result with a single atomic `rename` of
   * a staging directory and would otherwise have to rename over a directory this
   * method had just made. Opening loads nothing: the wall is read from disk per
   * request, and the only directory work this method does is decide whether the
   * wall is brand new and needs its welcome note.
   */
  static async open(options: StoreOptions): Promise<StickyWallStore> {
    const store = new StickyWallStore(options)
    /**
     * Whether the one-time migration failed and must be retried.
     *
     * A failed migration leaves the legacy wall untouched, and the contract is
     * that the NEXT start tries again. That retry only works if this start leaves
     * no note file behind: `isAlreadyPresent` treats any `.md` in the directory as
     * "already migrated", so seeding the welcome note after a failure would make
     * the legacy wall permanently invisible — one transient read error would cost
     * the user their whole 0.7.x wall, silently, forever.
     */
    let migrationFailed = false
    if (options.readLegacy !== undefined) {
      const result = await migrateNotes({
        notesDir: store.notesDir,
        readLegacy: options.readLegacy,
        ...(options.legacyNotesDir === undefined ? {} : { legacyNotesDir: options.legacyNotesDir }),
        ...(options.now === undefined ? {} : { now: options.now }),
      })
      if (!result.migrated && result.reason === 'failed') {
        migrationFailed = true
        // The legacy wall is untouched and the next start retries, so the plugin
        // still opens — empty rather than broken. Say so loudly enough that the
        // Host log explains why the user's notes are missing.
        store.log(`sticky-wall: legacy migration failed, opening an empty wall: ${result.error ?? 'unknown error'}`)
      }
    }
    await mkdir(store.notesDir, { recursive: true })
    // Never seed after a failure: the seed is what would cancel the retry.
    if (options.seedWelcomeNote && !migrationFailed) await store.seedWelcomeNote()
    return store
  }

  /**
   * The directory fingerprint: equal means no note file changed since it was
   * taken.
   *
   * This is the cheap poll behind the Client's background refresh. It stats the
   * directory and nothing else — no body is read — so a wall nobody touched costs
   * one listing, and an edit made OUTSIDE this store (an editor, the agent's file
   * tools, a second window) changes the number and triggers a reload. That is
   * exactly what the old write-counter revision could never do.
   */
  async revision(): Promise<number> {
    this.assertOpen()
    const files = await this.scan()
    return fingerprintOfWall(files, await this.statLinksFile())
  }

  /**
   * Close the store: drain queued writes, then refuse new ones.
   *
   * Draining is the point. A mutation that started before `close()` may still be
   * writing its file; dropping the chain would acknowledge a note to the Client
   * and then lose it on shutdown.
   */
  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    await this.chain
  }

  private assertOpen(): void {
    if (this.closed) throw new WallError('closed', 'The note wall is shutting down.')
  }

  /** Queue one mutation so its checks and writes cannot interleave with another. */
  private mutate<T>(job: () => Promise<T>): Promise<T> {
    const result = this.chain.then(job)
    this.chain = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  /** Absolute `.md` path for a note id. */
  pathOf(id: string): string {
    if (!isNoteId(id)) throw new WallError('invalid-ids', `Note id ${JSON.stringify(id)} cannot be a file name.`, { id })
    return join(this.notesDir, fileNameOf(id))
  }

  /** Absolute path of the wall's association file. */
  private linksPath(): string {
    return join(this.notesDir, LINKS_FILE_NAME)
  }

  /**
   * Stat `links.json` into the same shape a note scan produces, or `null` when
   * the wall has no association file.
   *
   * A directory or symlink at that name is not the file: only a regular file is
   * read, exactly like the note scan. A vanished file is the normal "empty
   * graph" answer; any other stat error is logged once and treated as absent so
   * a permission problem cannot take the whole wall down.
   */
  private async statLinksFile(): Promise<ScannedFile | null> {
    const path = this.linksPath()
    try {
      const info = await lstat(path)
      if (!info.isFile()) return null
      return { id: '', path, name: LINKS_FILE_NAME, size: info.size, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs, ino: info.ino, mtime: info.mtime }
    } catch (error) {
      if (isGoneError(error)) return null
      this.report(`links:stat:${errorText(error)}`, `sticky-wall: cannot stat ${LINKS_FILE_NAME}: ${errorText(error)}`)
      return null
    }
  }

  /**
   * Read the association file, never throwing for bad content.
   *
   * The returned `file` is the exact stat the caller should fold into the
   * fingerprint, so a snapshot's graph and its revision come from the same
   * observation. Parse problems keep whatever entries were usable and return a
   * stable problem token; the file itself is never rewritten here.
   */
  private async loadLinksFile(): Promise<{ links: Link[]; file: ScannedFile | null; error?: LinksProblem | undefined }> {
    const file = await this.statLinksFile()
    if (file === null) return { links: [], file: null }
    if (file.size > LIMITS.linksFileBytes) {
      this.report(
        `links:oversized:${String(file.size)}`,
        `sticky-wall: skipping oversized links file ${LINKS_FILE_NAME} (${String(file.size)} bytes)`,
      )
      return { links: [], file, error: 'oversized' }
    }
    let text: string
    try {
      text = await readFile(file.path, 'utf8')
    } catch (error) {
      // The file vanished after the stat: another writer removed it, which is not
      // a problem worth flagging.
      if (isGoneError(error)) return { links: [], file: null }
      this.report(
        `links:read:${errorText(error)}`,
        `sticky-wall: skipping unreadable links file ${LINKS_FILE_NAME}: ${errorText(error)}`,
      )
      return { links: [], file, error: 'unreadable' }
    }
    const parsed = parseLinksFile(text)
    if (parsed.error !== undefined) {
      this.report(
        `links:${parsed.error}`,
        parsed.error === 'newer-version'
          ? `sticky-wall: ${LINKS_FILE_NAME} was written by a newer build; leaving it untouched`
          : `sticky-wall: ${LINKS_FILE_NAME} is malformed; usable associations were kept`,
      )
    }
    return parsed.error === undefined ? { links: parsed.links, file } : { links: parsed.links, file, error: parsed.error }
  }

  /**
   * Persist associations atomically: sibling temp file, then rename over the
   * target. `serializeLinksFile` normalises and sorts, so a write cannot persist
   * a duplicate or a self-link.
   */
  private async writeLinksFile(links: readonly Link[]): Promise<void> {
    const target = this.linksPath()
    const temporary = `${target}.tmp`
    await mkdir(this.notesDir, { recursive: true })
    try {
      await writeFile(temporary, serializeLinksFile(links), 'utf8')
      await rename(temporary, target)
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => {})
      throw error
    }
  }

  /**
   * The links a read may hand out: pruned to existing note files, then capped.
   *
   * Pruning against the directory listing (archived notes included) drops edges
   * to notes that were deleted outside this store. The cap is a client-rendering
   * guard: a file inside the byte limit can still hold far more edges than the
   * documented wall maximum, and showing all of them would defeat the 2000-edge
   * promise. Truncation is reported, never silent.
   */
  private snapshotLinks(loaded: { links: Link[]; file: ScannedFile | null; error?: LinksProblem | undefined }, existingIds: ReadonlySet<string>): { links: Link[]; linksError?: LinksProblem | undefined } {
    const pruned = pruneLinks(loaded.links, existingIds)
    if (pruned.length <= LIMITS.links) {
      return loaded.error === undefined ? { links: pruned } : { links: pruned, linksError: loaded.error }
    }
    this.report(
      `links:too-many:${String(pruned.length)}`,
      `sticky-wall: ${LINKS_FILE_NAME} holds more than ${String(LIMITS.links)} associations; only the first ${String(LIMITS.links)} are shown`,
    )
    return { links: pruned.slice(0, LIMITS.links), linksError: loaded.error ?? 'too-many' }
  }

  /**
   * Refuse to rewrite a links file this build does not fully understand.
   *
   * Reads are fail-soft, writes are not: rewriting a newer schema, a file whose
   * JSON is broken or one too large to read would silently destroy relations the
   * user can still see. The error tells them what to fix; the file itself is left
   * exactly as it is.
   */
  private assertLinksWritable(loaded: { error?: LinksProblem | undefined }): void {
    const reason = loaded.error
    if (reason === undefined) return
    const message = reason === 'newer-version'
      ? `The association file ${LINKS_FILE_NAME} was written by a newer version; this build will not overwrite it.`
      : reason === 'oversized'
        ? `The association file ${LINKS_FILE_NAME} is too large to read; fix or remove it before changing associations.`
        : reason === 'unreadable'
          ? `The association file ${LINKS_FILE_NAME} could not be read; check its permissions before changing associations.`
          : reason === 'too-many'
            ? `The association file ${LINKS_FILE_NAME} holds more associations than this wall supports; trim it before changing associations.`
            : `The association file ${LINKS_FILE_NAME} is malformed; fix or remove it before changing associations.`
    throw new WallError('links-unreadable', message, { reason })
  }

  /**
   * Report a file problem once per distinct key.
   *
   * Reads happen per request now, so logging every skip would repeat the same
   * line on every poll. The key is the file name plus what failed, so a genuinely
   * new problem is still reported.
   */
  private report(key: string, message: string): void {
    if (this.reported.has(key)) return
    if (this.reported.size >= REPORTED_LIMIT) this.reported.clear()
    this.reported.add(key)
    this.log(message)
  }

  /**
   * Stat the notes directory into the files a read might use.
   *
   * Deliberately forgiving, because the directory is the user's: a subdirectory,
   * a file that is not named after a valid note id, or one that vanishes or
   * cannot be stat'ed is skipped and the rest of the wall still reads. No file
   * content is read here — this is the poll path as well as the first step of a
   * full read.
   */
  private async scan(): Promise<ScannedFile[]> {
    let entries
    try {
      entries = await readdir(this.notesDir, { withFileTypes: true })
    } catch (error) {
      // The directory was removed since the last write; an empty wall is the
      // right answer, and the first write recreates it.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
    const scanned = await mapLimit(entries, SCAN_CONCURRENCY, async (entry): Promise<ScannedFile | null> => {
      if (!entry.isFile()) return null
      const id = idOfFile(entry.name)
      if (id === null) return null
      const path = join(this.notesDir, entry.name)
      try {
        const info = await stat(path)
        // A dirent can race a rename/delete; only a regular file is a note.
        if (!info.isFile()) return null
        return { id, path, name: entry.name, size: info.size, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs, ino: info.ino, mtime: info.mtime }
      } catch (error) {
        // Vanished between the listing and the stat: another request removed it,
        // which is not a problem worth a log line.
        if (isGoneError(error)) return null
        this.report(`scan:${entry.name}:${errorText(error)}`, `sticky-wall: skipping unreadable note file ${entry.name}: ${errorText(error)}`)
        return null
      }
    })
    // Sorted by code unit, not locale: the fingerprint must be stable across
    // processes and host locales.
    return scanned
      .filter((file): file is ScannedFile => file !== null)
      .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
  }

  /**
   * Read and parse one scanned note file; `null` when it cannot be a note.
   *
   * The size cap is checked BEFORE the read: the point of it is not to hand a
   * 200 MB accidental paste to the parser at all.
   */
  private async readScan(file: ScannedFile): Promise<Note | null> {
    if (file.size > LIMITS.fileBytes) {
      this.report(
        `oversized:${file.name}:${String(file.size)}`,
        `sticky-wall: skipping oversized note file ${file.name} (${String(file.size)} bytes)`,
      )
      return null
    }
    let text: string
    try {
      text = await readFile(file.path, 'utf8')
    } catch (error) {
      // A file that vanished after the scan is not a problem: the deletion just
      // won the race with this read.
      if (isGoneError(error)) return null
      this.report(`read:${file.name}:${errorText(error)}`, `sticky-wall: skipping unreadable note file ${file.name}: ${errorText(error)}`)
      return null
    }
    try {
      const parsed = parseNoteFile(text, {
        fallbackId: file.id,
        // The file's own mtime is the only honest timestamp a hand-written note
        // has; a note WITH frontmatter keeps its authored timestamps.
        fallbackTime: file.mtime.toISOString(),
      })
      /**
       * Enforce the body limit on the way IN as well as on the way out.
       *
       * `LIMITS.fileBytes` (4 MB) is a different guard: a file can be well under
       * it and still carry a body twenty times the documented maximum. Such a
       * body used to read happily and then be impossible to save — every update
       * carrying it back was rejected with `body-too-long`, so the note was
       * trapped in the editor. It is also what the renderer would have to lay
       * out, and the client-side cost is linear in its length.
       *
       * The note is kept, not dropped: a hand-written file is the user's text, so
       * it reads with a `metaError` the card can flag, and the editor can still
       * shorten it.
       */
      const tooLong = parsed.note.body.length > LIMITS.body
        ? `body-too-long:${String(parsed.note.body.length)}`
        : undefined
      // The file name is the identity on disk. A frontmatter `id` that disagrees
      // (a hand-copied file, a rename) must not become a second address for the
      // same note: the next write would then land in a different file and leave
      // the read one behind.
      return {
        ...parsed.note,
        id: file.id,
        ...(tooLong === undefined ? {} : { metaError: parsed.note.metaError ?? tooLong }),
      }
    } catch (error) {
      this.report(`parse:${file.name}:${errorText(error)}`, `sticky-wall: skipping unreadable note file ${file.name}: ${errorText(error)}`)
      return null
    }
  }

  /** Read every scanned file, dropping the ones that cannot be notes. */
  private async readAll(files: readonly ScannedFile[]): Promise<Note[]> {
    const notes = await mapLimit(files, READ_CONCURRENCY, (file) => this.readScan(file))
    return notes.filter((note): note is Note => note !== null)
  }

  /**
   * Read one note by id straight from its file.
   *
   * A missing file (or an id that cannot be a file name) is `null`, not an
   * error: the caller decides whether that is a `not-found` or a harmless
   * "absent". This is also why the id is re-validated here — the agent tool and
   * the RPC both pass user text through.
   */
  private async readById(id: string): Promise<Note | null> {
    if (!isNoteId(id)) return null
    const path = join(this.notesDir, fileNameOf(id))
    let info
    try {
      // `lstat`, not `stat`: `scan()` only lists regular files, so following a
      // symlink here would return a note the wall never shows — and a write would
      // replace the link with a regular file, silently diverging from its target.
      info = await lstat(path)
    } catch (error) {
      if (isGoneError(error)) return null
      throw error
    }
    if (!info.isFile()) return null
    return this.readScan({ id, path, name: fileNameOf(id), size: info.size, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs, ino: info.ino, mtime: info.mtime })
  }

  /**
   * Persist one note.
   *
   * The bytes go to a sibling temp file and are then `rename`d over the target:
   * within one directory that is atomic, so a reader — or a crash — sees either
   * the old note or the new one and never a half-written file. Writing the
   * target directly would truncate it first, and a crash in that window loses
   * the note outright.
   */
  private async writeNote(note: Note): Promise<void> {
    const target = this.pathOf(note.id)
    const temporary = `${target}.tmp`
    await mkdir(this.notesDir, { recursive: true })
    // The temp name never ends in `.md`, so a crash that strands one here is
    // skipped by a scan as "not a note file" instead of being read back as a
    // half-written note or a duplicate.
    try {
      await writeFile(temporary, serializeNoteFile(note), 'utf8')
      await rename(temporary, target)
    } catch (error) {
      // A failed write must not leave debris beside a note the user can see.
      await rm(temporary, { force: true }).catch(() => {})
      throw error
    }
  }

  /** Remove one note file; already gone is not an error. */
  private async dropFile(id: string): Promise<void> {
    await rm(this.pathOf(id), { force: true })
  }

  /**
   * Reject a write that would take the live (non-archived) note count past
   * `maxNotes`.
   *
   * Every path that can make a note live goes through this — `create`, an
   * `update` that unarchives, and a batch restore — because the documented cap
   * is an invariant of the wall, not a hint on the create form. The caller
   * passes the notes it just read, so the check costs no extra disk read.
   */
  private assertRoom(notes: readonly Note[], incomingLive: number): void {
    if (incomingLive <= 0) return
    let live = 0
    for (const note of notes) if (!note.archived) live += 1
    const projected = live + incomingLive
    if (projected > this.maxNotes) {
      throw new WallError('wall-full', `The wall already holds ${this.maxNotes} notes; archive or delete one first.`, {
        limit: this.maxNotes,
        projected,
      })
    }
  }

  /**
   * Write the one-time welcome note on a brand-new wall.
   *
   * Emptiness is judged by the directory listing, not by parsing every note: the
   * seed must never write into a directory that already holds note files, even
   * ones this build cannot parse — that is how the 0.8.0 incident overwrote a
   * user's recovered wall.
   */
  private async seedWelcomeNote(): Promise<void> {
    if ((await this.scan()).length > 0) return
    const stamp = this.now().toISOString()
    const note: Note = {
      // A RANDOM id, not the literal `welcome`.
      //
      // The seeded note used to be written as `welcome.md`, which is a legal id
      // a 0.7.x wall could already own (the old seed used exactly that name). A
      // migration that recovered such a note and then let the seed run would
      // OVERWRITE the user's real note — which is precisely what happened during
      // the 0.8.0 incident's second restart. A fresh UUID can never collide.
      id: globalThis.crypto.randomUUID(),
      title: '便签墙',
      body: '随手记下一闪而过的灵感，或一件临时的工作。点右下角的 + 新建一张便签；按 ⌘/Ctrl + Enter 保存。',
      tags: ['开始'],
      color: 'yellow',
      pinned: true,
      archived: false,
      createdAt: stamp,
      updatedAt: stamp,
      // The one note the plugin places itself, so a brand-new wall opens with a
      // card that is obviously meant to be dragged.
      //
      // The position is chosen to be OUTSIDE the centrepiece reserve. It used to
      // be {120, 96}, which is squarely inside the reserved rectangle: a brand-new
      // wall therefore opened with the welcome note sitting on top of the capture
      // field, and every overlap assertion had to special-case it. Placing it in
      // the first ring keeps the invariant true from the very first note.
      layout: { x: 300, y: -420, rotate: -1.6, width: 'md' },
    }
    await this.writeNote(note)
  }

  /**
   * One note by id, or `null` when the wall has no such note.
   *
   * Read from disk on every call: a note edited outside the store is returned as
   * it is now, not as it was when the plugin started.
   */
  async read(id: string): Promise<Note | null> {
    this.assertOpen()
    return this.readById(id)
  }

  /**
   * The association graph, optionally restricted to one note's edges.
   *
   * One graph for the whole wall or the incident edges of one note; the same
   * pruning and cap as `snapshot()` apply, so the agent tool can never see more
   * edges than the Client would render. Malformed content is logged by the
   * loader and the usable part is returned; a read never throws for bad links.
   */
  async linksOf(id?: string): Promise<Link[]> {
    this.assertOpen()
    const files = await this.scan()
    const existingIds = new Set(files.map((file) => file.id))
    const graph = this.snapshotLinks(await this.loadLinksFile(), existingIds)
    if (id === undefined) return graph.links
    return graph.links.filter((link) => link.from === id || link.to === id)
  }

  /**
   * The notes on the other end of one note's associations.
   *
   * Sorted by id so two reads of an unchanged graph produce the same list; the
   * neighbour's own file is the source of its title, so an agent sees the note as
   * it is on disk right now rather than a cached summary.
   */
  async neighboursOf(id: string): Promise<Note[]> {
    this.assertOpen()
    if (!isNoteId(id)) return []
    const links = await this.linksOf(id)
    const neighbours = new Set<string>()
    for (const link of links) neighbours.add(link.from === id ? link.to : link.from)
    const notes: Note[] = []
    for (const neighbour of neighbours) {
      const note = await this.readById(neighbour)
      if (note !== null) notes.push(note)
    }
    return notes.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0))
  }

  /**
   * Read the wall and the two numbers the Client needs in one pass.
   *
   * One directory scan, one parse of each note, one fingerprint: the transport's
   * `list` must return notes AND whole-wall counts AND the revision they were
   * read at, and doing that as three separate store calls would read every file
   * three times.
   */
  async snapshot(includeArchived = false, sort: NoteSort = 'pinned'): Promise<StoreSnapshot> {
    this.assertOpen()
    const files = await this.scan()
    // One stat of links.json serves both the graph and the fingerprint, so the
    // revision a Client records always describes the links it just rendered.
    const loaded = await this.loadLinksFile()
    const all = await this.readAll(files)
    const existingIds = new Set(files.map((file) => file.id))
    const graph = this.snapshotLinks(loaded, existingIds)
    return {
      notes: project(all, includeArchived, sort),
      counts: countsOf(all),
      ...graph,
      revision: fingerprintOfWall(files, loaded.file),
    }
  }

  /** Every stored note, newest-relevant first; archived ones only on request. */
  async list(includeArchived = false, sort: NoteSort = 'pinned'): Promise<Note[]> {
    return (await this.snapshot(includeArchived, sort)).notes
  }

  /**
   * The wall's real composition: how many notes exist, live and archived.
   *
   * This is the ONLY honest source for those numbers. `list` returns a
   * projection — the default call omits archived notes entirely — so a caller
   * counting `archived` out of a `list` result is counting its own filter and
   * will read zero on a wall that has an archive. Every note on disk is counted
   * here, archived or not.
   */
  async counts(): Promise<WallCounts> {
    this.assertOpen()
    const files = await this.scan()
    return countsOf(await this.readAll(files))
  }

  /**
   * Create one note from a Client or agent submission.
   *
   * `options.centreReserve` is the Client's zoom-corrected version of the clear
   * rectangle around the wall's centrepiece. It only affects a note created
   * WITHOUT a layout: the Host places that note in the nearest free gap, which
   * is what makes a capture from the centre field appear right next to the field
   * instead of wherever an index-derived spiral happened to reach.
   */
  async create(
    input: NoteInput,
    id?: string,
    options: { centreReserve?: CentreReserve | undefined; links?: string[] | undefined } = {},
  ): Promise<Note> {
    this.assertOpen()
    return this.mutate(() => this.createNow(input, id, options))
  }

  private async createNow(
    input: NoteInput,
    id?: string,
    options: { centreReserve?: CentreReserve | undefined; links?: string[] | undefined } = {},
  ): Promise<Note> {
    const body = normalizeBody(input?.body)
    const title = normalizeTitle(input?.title)
    // An explicit id becomes a file name, so it has to be one we would accept
    // from disk as well; a generated UUID already satisfies this.
    if (id !== undefined && !isNoteId(id)) throw new WallError('invalid-ids', `Note id ${JSON.stringify(id)} cannot be a file name.`, { id })
    if (id !== undefined) {
      // The FILE is the identity, not whatever a previous read happened to
      // return: a note file big enough to be skipped at read, or one written by
      // another tool while this store was open, is a file the user still has.
      // Overwriting it with a fresh note would destroy it.
      // `lstat`: any path already at that name — a note file, a directory or a
      // symlink — must not be renamed over.
      const taken = await lstat(this.pathOf(id)).then(
        () => true,
        (error: NodeJS.ErrnoException) => {
          if (isGoneError(error)) return false
          throw error
        },
      )
      if (taken) throw new WallError('duplicate-id', `A note file named ${JSON.stringify(fileNameOf(id))} already exists.`, { id })
    }
    // The cap and the free-spot search both need the current wall; read it once.
    const existing = await this.readAll(await this.scan())
    this.assertRoom(existing, 1)
    const noteId = id ?? globalThis.crypto.randomUUID()
    /**
     * Validate every requested relation BEFORE the note exists.
     *
     * A create that names an absent or duplicate target must not leave a note
     * behind that the caller believes failed; the same rule as a batch delete.
     * The first target is also the placement anchor.
     */
    const linkTargets = Array.isArray(options.links)
      ? [...new Set(options.links.map((target) => String(target)))]
      : []
    if (linkTargets.length > LIMITS.linksPerNote) {
      throw new WallError('link-limit', `A note can hold at most ${String(LIMITS.linksPerNote)} associations.`, {
        kind: 'linksPerNote',
        limit: LIMITS.linksPerNote,
      })
    }
    const existingById = new Map(existing.map((candidate) => [candidate.id, candidate]))
    for (const target of linkTargets) {
      if (!isNoteId(target) || target === noteId) {
        throw new WallError('link-self', 'A note cannot be linked to itself.', { id: target })
      }
      if (!existingById.has(target)) throw new WallError('not-found', `No note with id ${JSON.stringify(target)}.`, { id: target })
    }
    const anchorNote = linkTargets.length === 0 ? undefined : existingById.get(linkTargets[0]!)
    const anchor = anchorNote === undefined
      ? undefined
      : (() => {
          const box = footprintOf(anchorNote, layoutOf(anchorNote, existing.indexOf(anchorNote)))
          return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
        })()
    const stamp = this.now().toISOString()
    const note: Note = {
      id: noteId,
      title,
      body,
      tags: normalizeTags(input?.tags),
      color: input?.color === undefined ? 'yellow' : normalizeColor(input.color),
      pinned: input?.pinned === true,
      archived: false,
      createdAt: stamp,
      updatedAt: stamp,
      layout: input?.layout === undefined ? null : normalizeLayout(input.layout),
    }
    // A note with no explicit placement gets the nearest free spot on the wall,
    // not `null`. `null` means "derive a position from my index", and that spiral
    // grows outward — so the user's tenth capture could land a screen away from
    // where they were looking, which reads as the capture having failed.
    if (note.layout === null) {
      note.layout = findFreeLayout(note, project(existing, true, 'pinned'), {
        centreReserve: normalizeReserve(options.centreReserve ?? CENTRE_RESERVE),
        ...(anchor === undefined ? {} : { anchor }),
      })
    }
    await this.writeNote(note)
    // Relations are written one at a time, after the note exists (an edge needs
    // a real endpoint). If any write fails, the note is removed and its edges
    // pruned, so a failed create leaves the wall exactly as it was.
    for (const target of linkTargets) {
      try {
        await this.linkNow(note.id, target)
      } catch (error) {
        await this.dropFile(note.id).catch(() => {})
        await this.pruneLinksAfterRemoval([note.id]).catch(() => {})
        throw error
      }
    }
    return note
  }

  /** Apply one patch; `updatedAt` moves only when a field actually changed. */
  async update(id: string, patch: NotePatch): Promise<Note> {
    this.assertOpen()
    return this.mutate(() => this.updateNow(id, patch))
  }

  private async updateNow(id: string, patch: NotePatch): Promise<Note> {
    // Read the note as it is on disk RIGHT NOW, so the patch is applied over an
    // external edit instead of over a stale copy held since startup.
    const current = await this.readById(id)
    if (current === null) throw new WallError('not-found', `No note with id ${JSON.stringify(id)}.`, { id })
    // The patch is applied OVER the current note, so `extra` (unknown
    // frontmatter keys the user or a newer build owns) rides through untouched.
    const next: Note = { ...current }
    if (patch?.body !== undefined) next.body = normalizeBodyForUpdate(patch.body, current.body.length)
    /**
     * Clear the over-limit flag once the body fits again.
     *
     * A hand-written note whose body exceeded the cap is marked so the card can
     * say why it is unsaveable. Shortening the body is the fix, so the mark has
     * to come off — otherwise the card keeps warning about a problem that no
     * longer exists. Any OTHER `metaError` (a malformed or newer frontmatter) is
     * left alone: it describes the file, not the length.
     */
    if (current.metaError?.startsWith('body-too-long') === true && next.body.length <= LIMITS.body) {
      next.metaError = undefined
    }
    if (patch?.title !== undefined) next.title = normalizeTitle(patch.title)
    if (patch?.tags !== undefined) next.tags = normalizeTags(patch.tags)
    if (patch?.color !== undefined) next.color = normalizeColor(patch.color)
    if (patch?.pinned !== undefined) next.pinned = patch.pinned === true
    if (patch?.archived !== undefined) next.archived = patch.archived === true
    // Restoring an archived note makes it live again, so it must fit the cap.
    if (current.archived && !next.archived) {
      this.assertRoom(await this.readAll(await this.scan()), 1)
    }
    const changed = (['body', 'title', 'color', 'pinned', 'archived'] as const).some((key) => next[key] !== current[key]) ||
      JSON.stringify(next.tags) !== JSON.stringify(current.tags)
    // A patch that changes nothing writes nothing: no file churn, no revision
    // change, so a polling Client sees no reason to re-render.
    if (!changed) return current
    next.updatedAt = this.now().toISOString()
    await this.writeNote(next)
    return next
  }

  /**
   * Create one undirected association, or update the label of an existing one.
   *
   * Links are wall-level data, so this never writes a `.md` file and never bumps
   * a note's `updatedAt`: relating two notes is not editing either note. The pair
   * is idempotent — asking twice returns the existing edge — and a label change
   * is the only thing that produces a second write.
   *
   * Endpoints must be note files that exist (archived notes included): a relation
   * to an id the wall cannot show would be invisible dead weight. A broken or
   * newer links file is refused rather than overwritten (see
   * {@link assertLinksWritable}).
   */
  async link(from: string, to: string, label?: string): Promise<Link> {
    this.assertOpen()
    return this.mutate(() => this.linkNow(from, to, label))
  }

  private async linkNow(from: string, to: string, label?: string): Promise<Link> {
    if (!isNoteId(from) || !isNoteId(to)) {
      throw new WallError('invalid-ids', `Link endpoints must be note ids, got ${JSON.stringify(from)} and ${JSON.stringify(to)}.`, { from, to })
    }
    if (from === to) throw new WallError('link-self', 'A note cannot be linked to itself.', { id: from })

    const files = await this.scan()
    const existingIds = new Set(files.map((file) => file.id))
    if (!existingIds.has(from)) throw new WallError('not-found', `No note with id ${JSON.stringify(from)}.`, { id: from })
    if (!existingIds.has(to)) throw new WallError('not-found', `No note with id ${JSON.stringify(to)}.`, { id: to })

    const loaded = await this.loadLinksFile()
    this.assertLinksWritable(loaded)
    // Prune before measuring: an edge to a note deleted outside this store must
    // not count toward the limit, and writing the graph back is a good moment to
    // drop it.
    const current = pruneLinks(loaded.links, existingIds)
    const key = edgeKey(from, to)
    const existing = current.find((link) => edgeKey(link.from, link.to) === key)

    if (existing !== undefined) {
      if (label === undefined) return existing
      const updated = normalizeLink({ from: existing.from, to: existing.to, label })
      if (updated === null) throw new WallError('invalid-ids', 'The association endpoints are not valid note ids.', { from, to })
      if (updated.label === existing.label) return existing
      await this.writeLinksFile(current.map((link) => (link === existing ? updated : link)))
      return updated
    }

    if (current.length >= LIMITS.links) {
      throw new WallError('link-limit', `The wall already holds ${String(LIMITS.links)} associations; remove one first.`, {
        kind: 'links',
        limit: LIMITS.links,
      })
    }
    const degreeOf = (id: string): number =>
      current.reduce((count, link) => count + (link.from === id || link.to === id ? 1 : 0), 0)
    for (const id of [from, to]) {
      if (degreeOf(id) >= LIMITS.linksPerNote) {
        throw new WallError('link-limit', `Note ${JSON.stringify(id)} already has ${String(LIMITS.linksPerNote)} associations; remove one first.`, {
          kind: 'linksPerNote',
          limit: LIMITS.linksPerNote,
          id,
        })
      }
    }

    const created = normalizeLink(label === undefined ? { from, to } : { from, to, label })
    if (created === null) throw new WallError('invalid-ids', 'The association endpoints are not valid note ids.', { from, to })
    await this.writeLinksFile([...current, created])
    return created
  }

  /**
   * Remove one undirected association; `false` when it was not there.
   *
   * Idempotent by design: a UI that loses a race with another window should be
   * able to retry "disconnect these two" without a spurious error. A broken or
   * newer links file is still refused, because the write would otherwise drop
   * data the read could not see.
   */
  async unlink(from: string, to: string): Promise<boolean> {
    this.assertOpen()
    return this.mutate(() => this.unlinkNow(from, to))
  }

  private async unlinkNow(from: string, to: string): Promise<boolean> {
    if (!isNoteId(from) || !isNoteId(to)) {
      throw new WallError('invalid-ids', `Link endpoints must be note ids, got ${JSON.stringify(from)} and ${JSON.stringify(to)}.`, { from, to })
    }
    const files = await this.scan()
    const existingIds = new Set(files.map((file) => file.id))
    const loaded = await this.loadLinksFile()
    this.assertLinksWritable(loaded)
    const current = pruneLinks(loaded.links, existingIds)
    const key = edgeKey(from, to)
    const next = current.filter((link) => edgeKey(link.from, link.to) !== key)
    if (next.length === current.length) return false
    await this.writeLinksFile(next)
    return true
  }

  /**
   * Drop every association touching a note that was just deleted.
   *
   * Called AFTER the note files are gone and never allowed to fail the delete: a
   * user who removed a note must not be told the removal failed because the
   * association file was read-only. A leftover edge is harmless — every read
   * prunes against the directory — and the next association write drops it.
   */
  private async pruneLinksAfterRemoval(removed: readonly string[]): Promise<void> {
    if (removed.length === 0) return
    const loaded = await this.loadLinksFile()
    // Never rewrite a file this build does not fully understand; pruned-on-read
    // is the safe alternative.
    if (loaded.error !== undefined) return
    const gone = new Set(removed)
    const next = loaded.links.filter((link) => !gone.has(link.from) && !gone.has(link.to))
    if (next.length === loaded.links.length) return
    try {
      await this.writeLinksFile(next)
    } catch (error) {
      this.report(
        `links:prune:${errorText(error)}`,
        `sticky-wall: notes removed but ${LINKS_FILE_NAME} could not be pruned: ${errorText(error)}`,
      )
    }
  }

  /**
   * Flip the archived flag on a batch; returns the notes that actually moved.
   *
   * Every id is resolved BEFORE the first write: a missing id rejects the whole
   * request, so a bad batch cannot leave half the selection archived while the
   * Client still believes the mutation failed.
   */
  async setArchived(ids: string[], archived: boolean): Promise<Note[]> {
    this.assertOpen()
    return this.mutate(() => this.setArchivedNow(ids, archived))
  }

  private async setArchivedNow(ids: string[], archived: boolean): Promise<Note[]> {
    const selected = assertIds(ids)
    // One read gives the validation state AND the records to write, so a
    // many-note batch does not stat/read the wall once per id on top of the cap.
    const all = await this.readAll(await this.scan())
    const byId = new Map(all.map((note) => [note.id, note]))
    const targets: Note[] = []
    for (const id of selected) {
      const current = byId.get(id)
      if (current === undefined) throw new WallError('not-found', `No note with id ${JSON.stringify(id)}.`, { id })
      if (current.archived !== archived) targets.push(current)
    }
    // A restore batch makes every target live; check the whole batch up front so
    // a partial restore can never exceed the cap.
    if (!archived) this.assertRoom(all, targets.length)
    const changed: Note[] = []
    const stamp = this.now().toISOString()
    for (const target of targets) {
      // Apply the flag to the file as it is NOW. Re-reading protects an edit that
      // an external writer saved after this batch was validated: writing the whole
      // file from the validation snapshot would revert that edit.
      const latest = await this.readById(target.id)
      if (latest === null) continue
      const next: Note = { ...latest, archived, updatedAt: stamp }
      await this.writeNote(next)
      changed.push(next)
    }
    return changed
  }

  /**
   * Delete a batch; returns the ids that were removed.
   *
   * The whole selection is resolved before the first delete, so a request
   * naming an absent note changes nothing: a caller is never told the batch
   * failed while part of it was already applied. Batch semantics match
   * {@link setArchived}.
   */
  async remove(ids: string[]): Promise<string[]> {
    this.assertOpen()
    return this.mutate(() => this.removeNow(ids))
  }

  private async removeNow(ids: string[]): Promise<string[]> {
    const selected = assertIds(ids)
    for (const id of selected) {
      // The file is the record; deleting it needs no parse, and a file too large
      // to read is still a file the caller named. `lstat` with an `isFile` check
      // keeps a directory or a symlink that happens to carry the id out of the
      // batch: `rm` without `recursive` would throw mid-way through and leave the
      // earlier deletions applied.
      let info
      try {
        info = await lstat(this.pathOf(id))
      } catch (error) {
        if (isGoneError(error)) throw new WallError('not-found', `No note with id ${JSON.stringify(id)}.`, { id })
        throw error
      }
      if (!info.isFile()) throw new WallError('not-found', `No note with id ${JSON.stringify(id)}.`, { id })
    }
    const removed: string[] = []
    for (const id of selected) {
      await this.dropFile(id)
      removed.push(id)
    }
    await this.pruneLinksAfterRemoval(removed)
    return removed
  }

  /**
   * Move one card on the free canvas.
   *
   * Moving is its own operation rather than an `update` patch: it deliberately
   * does NOT bump `updatedAt`, because rearranging a wall is not editing a
   * note's content and must not reshuffle a "by updated" sort. The write is
   * still serialised on the mutation chain so two drags cannot race.
   */
  async move(id: string, layout: NoteLayout): Promise<Note> {
    this.assertOpen()
    return this.mutate(() => this.moveNow(id, layout))
  }

  private async moveNow(id: string, layout: NoteLayout): Promise<Note> {
    const current = await this.readById(id)
    if (current === null) throw new WallError('not-found', `No note with id ${JSON.stringify(id)}.`, { id })
    const next = normalizeLayout(layout)
    // The same placement again is a no-op: no write, no revision change.
    if (sameLayout(current.layout, next)) return current
    const moved: Note = { ...current, layout: next }
    await this.writeNote(moved)
    return moved
  }

  /**
   * Tidy the wall: repack every note into a deterministic shelf arrangement.
   *
   * Returns only the notes that actually moved, so the Client can reconcile
   * without refetching the whole wall, and pressing tidy on an already-tidy
   * wall is a no-op instead of a write storm.
   */
  async arrange(options: { centreReserve?: CentreReserve | undefined; group?: boolean | undefined } = {}): Promise<Note[]> {
    this.assertOpen()
    return this.mutate(() => this.arrangeNow(options))
  }

  private async arrangeNow(options: { centreReserve?: CentreReserve | undefined; group?: boolean | undefined } = {}): Promise<Note[]> {
    // Every note, archived ones included. Packing only the live set left an
    // archived-but-visible card at its dragged position, on top of the freshly
    // tidied ones — the wall has to be tidy in every filter, not just the
    // default one.
    const current = project(await this.readAll(await this.scan()), true, 'pinned')
    // Only the explicit grouped mode reads the relation file; the default tidy
    // keeps its old cost and its old result.
    const links = options.group === true ? (await this.loadLinksFile()).links : []
    const planned = arrangeLayouts(current, {
      centreReserve: normalizeReserve(options.centreReserve ?? CENTRE_RESERVE),
      group: options.group === true,
      links,
    })
    const changed: Note[] = []
    for (const note of current) {
      const target = planned.get(note.id)
      if (target === undefined || sameLayout(note.layout, target)) continue
      // Re-read literally before the write: packing a large wall takes long
      // enough that an external editor can save a body in between, and writing
      // the whole file from the packing snapshot would revert it. The placement
      // still comes from the planned pass; only the content is taken fresh.
      const latest = await this.readById(note.id)
      if (latest === null) continue
      const moved: Note = { ...latest, layout: target }
      await this.writeNote(moved)
      changed.push(moved)
    }
    return changed
  }

  /**
   * Permanently remove every archived note.
   *
   * The archived set is read once and deleted in order; a delete failure stops
   * the sweep and surfaces, leaving the remaining archived notes intact rather
   * than reporting a clean sweep that did not happen.
   */
  async clearArchived(): Promise<string[]> {
    this.assertOpen()
    return this.mutate(() => this.clearArchivedNow())
  }

  private async clearArchivedNow(): Promise<string[]> {
    const archived = (await this.readAll(await this.scan())).filter((note) => note.archived).map((note) => note.id)
    const removed: string[] = []
    for (const id of archived) {
      // Re-check right before the delete. If an external edit unarchived the note
      // after the sweep listed it, deleting it would be data loss.
      const latest = await this.readById(id)
      if (latest === null || !latest.archived) continue
      await this.dropFile(id)
      removed.push(id)
    }
    await this.pruneLinksAfterRemoval(removed)
    return removed
  }

  /** Compact plain-text digest of the wall for the model-facing tool. */
  async summary(limit = 20): Promise<{ total: number; archived: number; notes: Note[] }> {
    this.assertOpen()
    const all = await this.list(true, 'updated')
    return {
      total: all.length,
      archived: all.filter((note) => note.archived).length,
      notes: all.slice(0, Math.max(1, Math.min(limit, LIMITS.listLimit))),
    }
  }
}
