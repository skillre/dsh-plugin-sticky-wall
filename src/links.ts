/**
 * The wall's association file: `links.json` beside the notes.
 *
 * A link is CANVAS data, not a note field. The notes own their prose and their
 * placement; the wall owns which notes are connected. Keeping relations in one
 * wall-level file is what makes an undirected pair symmetric: both endpoints see
 * the same edge, deleting either side can prune it once, and a later label or
 * arrow mode needs no migration of every `.md` on disk.
 *
 * This module is deliberately PURE: no `fs`, no clock, no logging. The store
 * decides where the file lives, checks its size, writes it atomically and logs
 * failures. Here we only turn text into links and links into text, which makes
 * every failure mode testable without a temporary directory.
 *
 * Four properties matter more than completeness:
 *
 * 1. **Never throw on bad input.** `parseLinksFile` always returns a result. A
 *    file mangled by hand, half-written by another tool or written by a newer
 *    build yields no links plus a stable error code, never an exception that
 *    would take the whole wall down: the notes are still readable and the user
 *    can fix the file.
 *
 * 2. **One edge per pair.** v1 is undirected, so `A -> B` and `B -> A` are the
 *    SAME relation; `edgeKey()` collapses them. `from`/`to` still remember which
 *    way it was authored, so a future arrow mode can read the direction without
 *    changing the format.
 *
 * 3. **Stable bytes.** Serialization sorts by the undirected key and pretty
 *    prints deterministically, so a no-op save cannot churn the file's mtime and
 *    trigger a spurious wall refresh (the revision is a file fingerprint).
 *
 * 4. **The file is the whole graph.** There is no merge with anything else: what
 *    `parseLinksFile` returns is exactly what the wall shows.
 */

import { isNoteId } from './frontmatter.js'
import { LIMITS, type Link } from './types.js'

/** The file's basename inside the notes directory. */
export const LINKS_FILE_NAME = 'links.json'

/** The format generation this build writes and understands. */
export const LINKS_VERSION = 1

/**
 * Why a links file could not be read completely.
 *
 * - `malformed`: not JSON, wrong shape, an invalid endpoint, or a self-link. Any
 *   readable entries are still returned, so one bad line does not hide an
 *   otherwise usable graph.
 * - `newer-version`: a build that knows a newer schema wrote this file. Its
 *   contents are NOT interpreted (the semantics may have changed); the store
 *   keeps the file untouched.
 */
export type LinksFileError = 'malformed' | 'newer-version'

/** What one parse produced: the usable graph plus why it may be incomplete. */
export interface ParsedLinksFile {
  links: Link[]
  error?: LinksFileError | undefined
}

/** Whether a value can be treated as a JSON object (not null, not an array). */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Strip a UTF-8 BOM a Windows editor may leave at the start of the file.
 *
 * `JSON.parse` rejects it, and failing a hand-edited graph on an invisible byte
 * would be a confusing way to lose the wall's associations.
 */
function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

/**
 * The order-independent identity of one undirected edge.
 *
 * Note ids only use `[A-Za-z0-9_-]`, so `|` can never appear inside one and is
 * safe as the separator. The smaller id goes first so both spellings of the same
 * pair hash to the same key.
 */
export function edgeKey(from: string, to: string): string {
  return from < to ? `${from}|${to}` : `${to}|${from}`
}

/**
 * Normalize an optional label: one trimmed, whitespace-collapsed line, capped at
 * the documented limit. Absent, blank and non-string labels become `undefined`.
 *
 * Truncating rather than rejecting matches how a note's title is read from its
 * frontmatter: a hand-edited overlong label should still show, not make the
 * whole relation unreadable. The transport layer rejects an overlong label on
 * the way IN, so this only governs files written outside the plugin.
 */
function normalizeLabel(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const label = raw.replace(/\s+/g, ' ').trim().slice(0, LIMITS.linkLabel)
  return label === '' ? undefined : label
}

/**
 * Turn one raw value into a link, or `null` when it cannot be one.
 *
 * Endpoints are validated with the same rule that decides whether an id may be a
 * note file name, so a relation can never point at something the wall cannot
 * address. A self-link is dropped: "this note relates to itself" has no visual
 * or semantic meaning and would render as a degenerate zero-length curve.
 */
export function normalizeLink(raw: unknown): Link | null {
  if (!isRecord(raw)) return null
  const from = typeof raw.from === 'string' ? raw.from.trim() : ''
  const to = typeof raw.to === 'string' ? raw.to.trim() : ''
  if (!isNoteId(from) || !isNoteId(to) || from === to) return null
  const label = normalizeLabel(raw.label)
  return label === undefined ? { from, to } : { from, to, label }
}

/**
 * Keep the first occurrence of each undirected pair.
 *
 * First-wins is deliberate: it lets the parser and the serializer share one rule
 * without a second, implicit "which duplicate was more recent" policy. The
 * store's `link` action updates a label explicitly instead of relying on order.
 */
export function dedupeLinks(links: readonly Link[]): Link[] {
  const seen = new Set<string>()
  const unique: Link[] = []
  for (const link of links) {
    const key = edgeKey(link.from, link.to)
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(link)
  }
  return unique
}

/**
 * Drop every edge with an endpoint the wall no longer has.
 *
 * `existingIds` is the set of note files currently on disk, ARCHIVED NOTES
 * INCLUDED: archiving keeps the file and the relation, so the pair survives a
 * hide/show cycle. A relation to a note that was really deleted is dangling and
 * filtered here rather than rewritten eagerly, which keeps a read from becoming
 * a write.
 */
export function pruneLinks(links: readonly Link[], existingIds: ReadonlySet<string>): Link[] {
  return links.filter((link) => existingIds.has(link.from) && existingIds.has(link.to))
}

/** Sort one graph by its undirected key, for deterministic serialization. */
function ordered(links: readonly Link[]): Link[] {
  return [...links].sort((left, right) => {
    const a = edgeKey(left.from, left.to)
    const b = edgeKey(right.from, right.to)
    if (a !== b) return a < b ? -1 : 1
    // The key already decides the pair; the direction is the only tie left.
    if (left.from !== right.from) return left.from < right.from ? -1 : 1
    if (left.to !== right.to) return left.to < right.to ? -1 : 1
    return 0
  })
}

/**
 * Read one `links.json` file.
 *
 * Never throws. The version is checked before the entries: a file from a newer
 * build is not interpreted at all, because a schema change may make a link mean
 * something this build cannot render. Within version 1 every invalid entry is
 * skipped and the valid ones are kept, with `malformed` telling the caller the
 * graph it sees is incomplete.
 *
 * An absent `version` is accepted as version 1: a hand-written
 * `{ "links": [...] }` is a reasonable way to seed a graph, and the wire schema
 * is otherwise explicit everywhere else.
 */
export function parseLinksFile(text: string): ParsedLinksFile {
  const source = stripBom(text)
  if (source.trim() === '') return { links: [], error: 'malformed' }

  let raw: unknown
  try {
    raw = JSON.parse(source)
  } catch {
    return { links: [], error: 'malformed' }
  }

  if (!isRecord(raw) || !Array.isArray(raw.links)) return { links: [], error: 'malformed' }

  if (raw.version !== undefined) {
    if (typeof raw.version !== 'number' || !Number.isInteger(raw.version)) {
      return { links: [], error: 'malformed' }
    }
    if (raw.version > LINKS_VERSION) return { links: [], error: 'newer-version' }
    if (raw.version !== LINKS_VERSION) return { links: [], error: 'malformed' }
  }

  const links: Link[] = []
  let dropped = false
  for (const entry of raw.links) {
    const link = normalizeLink(entry)
    if (link === null) {
      dropped = true
      continue
    }
    links.push(link)
  }

  // Duplicates are legal input (two tools may have added the same pair) and are
  // collapsed silently; only entries that cannot be a link at all are flagged.
  const unique = dedupeLinks(links)
  return dropped ? { links: unique, error: 'malformed' } : { links: unique }
}

/**
 * Write one graph back to bytes.
 *
 * Every invariant the parser accepts is enforced again here, so a caller cannot
 * persist a self-link or a duplicate even if it builds the array by hand. The
 * output is stable: the same graph always produces the same bytes, no matter in
 * which order the caller collected the edges.
 */
export function serializeLinksFile(links: readonly Link[]): string {
  const clean: Link[] = []
  for (const link of links) {
    const normalized = normalizeLink(link)
    if (normalized !== null) clean.push(normalized)
  }
  const payload = ordered(dedupeLinks(clean)).map((link) =>
    link.label === undefined
      ? { from: link.from, to: link.to }
      : { from: link.from, to: link.to, label: link.label },
  )
  // Two-space indentation and a trailing newline: the file is meant to be
  // readable (and editable) by a person, and POSIX text files end with one.
  return `${JSON.stringify({ version: LINKS_VERSION, links: payload }, null, 2)}\n`
}
