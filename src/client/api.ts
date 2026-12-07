/**
 * Typed Client-side API over the Host's exact Connection route.
 *
 * The browser RPC caller validates the envelope and the correlation id, so this
 * layer only has to unwrap the endpoint's own result: `ok: true` returns the
 * value, `ok: false` throws an {@link ActionError} carrying the Host's stable
 * code and message. No Host object, function or live Session value crosses this
 * boundary — only lossless JSON.
 */

import type { ClientConnectionLike, RpcResult } from './contracts.js'
import { ENDPOINT } from '../types.js'
import type { CentreReserve, Link, LinkResult, MutationResult, Note, NoteInput, NoteLayout, NotePatch, UnlinkResult, WallCounts, WallRequest, WallSnapshot } from '../types.js'

/** Failure raised by the Host; `code` is stable enough to switch on. */
export class ActionError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message)
    this.name = 'ActionError'
  }
}

/** The one API face the view uses. */
export interface ClientApi {
  list(includeArchived: boolean, sort: 'pinned' | 'created' | 'updated', signal?: AbortSignal): Promise<WallSnapshot>
  /**
   * Read the Host's directory fingerprint without paying for the whole wall.
   *
   * The panel refreshes on focus, on becoming visible, and on a slow interval.
   * A refresh that pulled every note body each time would dominate the channel
   * for a wall nobody has touched, so the poll asks for the fingerprint alone
   * and only refetches when it differs from the revision the Client already
   * holds. The fingerprint is derived from the note files themselves, so a note
   * edited on disk outside the plugin also changes it.
   */
  revision(signal?: AbortSignal): Promise<number>
  create(input: NoteInput, signal?: AbortSignal, options?: { centreReserve?: CentreReserve | undefined; links?: string[] | undefined }): Promise<Note>
  update(id: string, patch: NotePatch, signal?: AbortSignal): Promise<Note>
  /** Relate two notes; idempotent and undirected. */
  link(from: string, to: string, label?: string, signal?: AbortSignal): Promise<Link>
  /** Remove the edge between two notes; `false` when it was not there. */
  unlink(from: string, to: string, signal?: AbortSignal): Promise<boolean>
  archive(ids: string[], archived: boolean, signal?: AbortSignal): Promise<Note[]>
  remove(ids: string[], signal?: AbortSignal): Promise<string[]>
  clearArchived(signal?: AbortSignal): Promise<string[]>
  move(id: string, layout: NoteLayout, signal?: AbortSignal): Promise<Note>
  arrange(signal?: AbortSignal, options?: { centreReserve?: CentreReserve | undefined; group?: boolean | undefined }): Promise<Note[]>
}

/** Unwrap one endpoint result, converting a failure into a thrown error. */
function unwrap<T>(result: RpcResult<T>): T {
  if (result === null || typeof result !== 'object' || !('ok' in result)) throw new ActionError('invalid-response', 'The Host returned an invalid sticky-wall response.')
  if (!result.ok) throw new ActionError(result.error.code, result.error.message, result.error.details)
  return result.value
}

/**
 * Coerce the Host's counts into the typed shape, falling back to the returned
 * notes only when the Host said nothing.
 *
 * The fallback is a LAST resort, not an equivalent: the notes array is a
 * filtered projection, so counting it under-reports archived notes whenever the
 * request excluded them. It exists so an older or malformed Host still yields
 * usable numbers instead of `NaN` in the tally; the real counts come from the
 * Host, which is the only side that sees every note.
 */
function normalizeCounts(raw: WallCounts | undefined, notes: Note[]): WallCounts {
  if (raw !== undefined && raw !== null && typeof raw === 'object') {
    const total = typeof raw.total === 'number' && Number.isFinite(raw.total) ? raw.total : notes.length
    const archived = typeof raw.archived === 'number' && Number.isFinite(raw.archived) ? raw.archived : 0
    const live = typeof raw.live === 'number' && Number.isFinite(raw.live) ? raw.live : Math.max(0, total - archived)
    return { total, live, archived }
  }
  const archived = notes.filter((note) => note.archived).length
  return { total: notes.length, live: notes.length - archived, archived }
}

/** Create the API bound to this plugin's Fiber lifetime. */
export function createApi(connection: ClientConnectionLike, lifetime: AbortSignal): ClientApi {
  const call = async <T>(request: WallRequest, signal?: AbortSignal): Promise<T> => {
    const signalToUse = signal === undefined ? lifetime : AbortSignal.any([lifetime, signal])
    return unwrap(await connection.rpc.call<T>('/api', ENDPOINT, request, signalToUse))
  }
  return {
    async list(includeArchived, sort, signal) {
      const value = await call<WallSnapshot>({ action: 'list', includeArchived, sort }, signal)
      // The Host always answers with the full snapshot shape. A malformed reply
      // is normalised into an empty-but-typed snapshot rather than left as
      // `undefined`, so a caller can never crash on `snapshot.notes`.
      const notes = Array.isArray(value?.notes) ? value.notes : []
      // An older or malformed Host answers without a graph. An empty array plus
      // no error token is the same thing a wall with no associations looks like,
      // so the Client degrades to "no lines" instead of failing the whole read.
      const links = Array.isArray(value?.links) ? value.links : []
      const linksError = typeof value?.linksError === 'string' && value.linksError !== '' ? value.linksError : undefined
      return {
        notes,
        counts: normalizeCounts(value?.counts, notes),
        links,
        ...(linksError === undefined ? {} : { linksError }),
        revision: typeof value?.revision === 'number' ? value.revision : 0,
        notesDir: typeof value?.notesDir === 'string' ? value.notesDir : '',
        domain: value?.domain ?? { name: '', version: 0 },
      }
    },
    async revision(signal) {
      const value = await call<{ revision: number }>({ action: 'revision' }, signal)
      // `-1` means "the Host did not answer with a counter", which the caller
      // treats as "unknown, so refetch rather than assume nothing changed".
      return typeof value?.revision === 'number' ? value.revision : -1
    },
    async create(input, signal, options) {
      const value = await call<MutationResult>(
        {
          action: 'create',
          note: input,
          ...(options?.centreReserve === undefined ? {} : { centreReserve: options.centreReserve }),
          ...(options?.links === undefined ? {} : { links: options.links }),
        },
        signal,
      )
      const note = value?.changed?.[0]
      if (!note) throw new ActionError('invalid-response', 'The Host created no note.')
      return note
    },
    async update(id, patch, signal) {
      const value = await call<MutationResult>({ action: 'update', id, patch }, signal)
      const note = value?.changed?.[0]
      if (!note) throw new ActionError('invalid-response', 'The Host updated no note.')
      return note
    },
    async link(from, to, label, signal) {
      const value = await call<LinkResult>(
        label === undefined ? { action: 'link', from, to } : { action: 'link', from, to, label },
        signal,
      )
      const link = value?.link
      if (!link) throw new ActionError('invalid-response', 'The Host did not return the created link.')
      return link
    },
    async unlink(from, to, signal) {
      const value = await call<UnlinkResult>({ action: 'unlink', from, to }, signal)
      if (typeof value?.removed !== 'boolean') throw new ActionError('invalid-response', 'The Host did not report the removed link.')
      return value.removed
    },
    async archive(ids, archived, signal) {
      const value = await call<MutationResult>({ action: 'archive', ids, archived }, signal)
      return Array.isArray(value?.changed) ? value.changed : []
    },
    async remove(ids, signal) {
      const value = await call<MutationResult>({ action: 'delete', ids }, signal)
      return Array.isArray(value?.removed) ? value.removed : []
    },
    async clearArchived(signal) {
      const value = await call<MutationResult>({ action: 'clear-archived' }, signal)
      return Array.isArray(value?.removed) ? value.removed : []
    },
    async move(id, layout, signal) {
      const value = await call<MutationResult>({ action: 'move', id, layout }, signal)
      const note = value?.changed?.[0]
      if (!note) throw new ActionError('invalid-response', 'The Host moved no note.')
      return note
    },
    async arrange(signal, options) {
      const value = await call<MutationResult>(
        {
          action: 'arrange',
          ...(options?.centreReserve === undefined ? {} : { centreReserve: options.centreReserve }),
          ...(options?.group === undefined ? {} : { group: options.group }),
        },
        signal,
      )
      return Array.isArray(value?.changed) ? value.changed : []
    },
  }
}
