/**
 * Host ↔ Client transport: one exact Fetch route inside Connection's fence.
 *
 * Connection owns the Host/Origin check, the browser-session authentication and
 * the Peer scope; this module registers one exact `POST /api/<endpoint>` route
 * and only has to validate its own envelope and payload. No physical server, no
 * Express, and no second RPC channel is claimed.
 *
 * The wire envelope is the inspected Connection unary shape:
 * `{ type: 'client-request', rpcId, method, payload }` in and
 * `{ type: 'server-response', rpcId, result: { ok: true, value } | { ok: false, error } }`
 * out. A non-owner Peer is rejected by Connection before this handler runs.
 */

import { z } from 'zod'
import { WallError, type StoreSnapshot } from './store.js'
import {
  COLORS,
  ENDPOINT,
  LIMITS,
  SORTS,
  WIDTHS,
  type CentreReserve,
  type Link,
  type LinkResult,
  type MutationResult,
  type Note,
  type NoteInput,
  type NoteLayout,
  type NotePatch,
  type NoteSort,
  type UnlinkResult,
  type WallRequest,
  type WallResult,
} from './types.js'

/** Path of the exact route, under the shared `/api` channel. */
export const EXECUTE_PATH = `/api/${ENDPOINT}`

/** One buffered exact Fetch route as the Connection registry accepts it. */
export interface FetchRoute {
  readonly path: string
  readonly methods: readonly ['POST']
  readonly requestBody: 'buffered'
  readonly fetch: (request: Request) => Promise<Response>
}

/** The Host Connection face this plugin depends on. */
export interface HostConnection {
  readonly fetch: { register(route: FetchRoute): () => Promise<void> }
}

/** The store operations the route dispatches onto. */
export interface WallActions {
  /**
   * The notes the caller asked for, the wall's real composition and the
   * directory fingerprint they were read at.
   *
   * One call, not three, because every read now goes to disk: splitting this
   * into `list()` + `counts()` + `revision()` would read and parse every note
   * file once per number. `counts` is still counted over EVERY stored note, so
   * a count taken from the filtered `notes` array is never substituted.
   */
  snapshot(includeArchived?: boolean, sort?: NoteSort): Promise<StoreSnapshot>
  /**
   * The Host's directory fingerprint, for the Client's cheap poll.
   *
   * Async because it stats the real directory: an edit made outside the store
   * (by an editor, a file tool or another window) must change this number.
   */
  revisionOf(): Promise<number>
  /** Absolute directory the notes live in. */
  readonly notesDir: string
  create(input: NoteInput, id?: string, options?: { centreReserve?: CentreReserve | undefined; links?: string[] | undefined }): Promise<Note>
  update(id: string, patch: NotePatch): Promise<Note>
  /**
   * Create (or relabel) one undirected association.
   *
   * The pair is unique whichever way round it is written; the store returns the
   * edge as it now exists, so a Client can reconcile without a second read.
   */
  link(from: string, to: string, label?: string): Promise<Link>
  /** Remove one undirected association; `false` when it was not there. */
  unlink(from: string, to: string): Promise<boolean>
  setArchived(ids: string[], archived: boolean): Promise<Note[]>
  remove(ids: string[]): Promise<string[]>
  clearArchived(): Promise<string[]>
  move(id: string, layout: NoteLayout): Promise<Note>
  arrange(options?: { centreReserve?: CentreReserve | undefined; group?: boolean | undefined }): Promise<Note[]>
}

const envelopeSchema = z.object({
  type: z.literal('client-request'),
  rpcId: z.string(),
  method: z.string(),
  payload: z.unknown(),
})

const colorSchema = z.enum(COLORS)
const sortSchema = z.enum(SORTS)
const idSchema = z.string().min(1).max(128)
const idsSchema = z.array(idSchema).min(1).max(LIMITS.bulk)

/** One card placement; only the shape is validated here.
 *
 * The bounds are deliberately NOT enforced with `.min/.max`: a user who drags a
 * card past the world edge should get a clamped position, not an error toast.
 * The store clamps with `clampLayout`, which is the single place the policy
 * lives; rejecting here made that clamp unreachable over RPC. Non-finite values
 * are still refused, because there is no sensible clamp for NaN or Infinity.
 */
const layoutSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
    rotate: z.number().finite(),
    width: z.enum(WIDTHS),
  })
  .strict()

/**
 * The clear rectangle the Client reserves around the wall's centrepiece.
 *
 * The half-extents describe its SIZE and `x`/`y` its POSITION in world space: the
 * centrepiece is a screen-space overlay, so on a panned or zoomed wall the patch
 * of world it covers is not the origin. Omitting the position means the origin,
 * which is where a freshly framed wall puts the field.
 *
 * Bounds are NOT enforced here for the same reason the layout's are not: the
 * store normalizes with `normalizeReserve`, which caps an absurd value instead of
 * erroring, so a deeply zoomed-out wall still gets a wall. Non-finite values are
 * refused, because there is no sensible clamp for NaN.
 */
const reserveSchema = z
  .object({
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    halfWidth: z.number().finite(),
    halfHeight: z.number().finite(),
  })
  .strict()

const requestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list'), includeArchived: z.boolean().optional(), sort: sortSchema.optional() }).strict(),
  z.object({ action: z.literal('revision') }).strict(),
  z
    .object({
      action: z.literal('create'),
      note: z
        .object({
          body: z.string().max(LIMITS.body),
          title: z.string().max(LIMITS.title).optional(),
          tags: z.array(z.string().max(LIMITS.tag)).max(LIMITS.tags).optional(),
          color: colorSchema.optional(),
          pinned: z.boolean().optional(),
          layout: layoutSchema.nullable().optional(),
        })
        .strict(),
      // The Client's zoom-corrected centre reserve, so a note created without a
      // layout is placed in a gap that is genuinely free on screen.
      centreReserve: reserveSchema.optional(),
      // Existing notes to relate the new note to. The first one is also the
      // anchor for its placement, which is why this belongs to the create
      // request rather than a follow-up link call.
      links: z.array(idSchema).max(LIMITS.linksPerNote).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('update'),
      id: idSchema,
      patch: z
        .object({
          // An empty body is accepted on update: clearing the editor and saving
          // must work instead of trapping the user in a validation error. Create
          // still requires text, which the store enforces.
          body: z.string().max(LIMITS.body).optional(),
          title: z.string().max(LIMITS.title).optional(),
          tags: z.array(z.string().max(LIMITS.tag)).max(LIMITS.tags).optional(),
          color: colorSchema.optional(),
          pinned: z.boolean().optional(),
          archived: z.boolean().optional(),
        })
        .strict(),
    })
    .strict(),
  // A link label is display-only, but it still reaches a JSON file and the SVG
  // layer: bounded here so an absurd payload never gets that far.
  z.object({ action: z.literal('link'), from: idSchema, to: idSchema, label: z.string().max(LIMITS.linkLabel).optional() }).strict(),
  z.object({ action: z.literal('unlink'), from: idSchema, to: idSchema }).strict(),
  z.object({ action: z.literal('archive'), ids: idsSchema, archived: z.boolean() }).strict(),
  z.object({ action: z.literal('delete'), ids: idsSchema }).strict(),
  z.object({ action: z.literal('clear-archived') }).strict(),
  z.object({ action: z.literal('move'), id: idSchema, layout: layoutSchema }).strict(),
  z.object({ action: z.literal('arrange'), centreReserve: reserveSchema.optional(), group: z.boolean().optional() }).strict(),
])

/** A JSON response with no-store caching; the wall is always live state. */
function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
}

/** One server-response success envelope. */
function success(rpcId: string, value: unknown): Response {
  return json({ type: 'server-response', rpcId, result: { ok: true, value } })
}

/** One server-response failure envelope, using a stable plugin-owned code. */
function failure(rpcId: string, code: string, message: string, details: Record<string, unknown> = {}): Response {
  return json({ type: 'server-response', rpcId, result: { ok: false, error: { code: `sticky-wall/${code}`, message, details } } })
}

/** Recover the correlation id from any body shape so failures stay correlatable. */
function correlation(body: unknown): string {
  return body !== null && typeof body === 'object' && 'rpcId' in body && typeof body.rpcId === 'string' ? body.rpcId : 'invalid-request'
}

/** Dispatch one validated request onto the store. */
async function dispatch(actions: WallActions, request: WallRequest): Promise<unknown> {
  switch (request.action) {
    case 'list': {
      // One disk pass gives the notes, the whole-wall counts and the revision
      // they belong to; the Client stores all three from one response.
      const snapshot = await actions.snapshot(request.includeArchived, request.sort)
      return {
        notes: snapshot.notes,
        counts: snapshot.counts,
        // The association graph rides on the same read as the notes: a Client
        // must never render a wall whose links came from a different moment.
        links: snapshot.links,
        ...(snapshot.linksError === undefined ? {} : { linksError: snapshot.linksError }),
        revision: snapshot.revision,
        notesDir: actions.notesDir,
        domain: { name: 'sticky-wall', version: 3 },
      }
    }
    case 'revision':
      return { revision: await actions.revisionOf() }
    case 'create': {
      const options: { centreReserve?: CentreReserve; links?: string[] } = {}
      if (request.centreReserve !== undefined) options.centreReserve = request.centreReserve
      if (request.links !== undefined) options.links = request.links
      return { action: 'create', changed: [await actions.create(request.note, undefined, options)], removed: [] } satisfies MutationResult
    }
    case 'update':
      return { action: 'update', changed: [await actions.update(request.id, request.patch)], removed: [] } satisfies MutationResult
    case 'link':
      return { action: 'link', link: await actions.link(request.from, request.to, request.label) } satisfies LinkResult
    case 'unlink':
      return { action: 'unlink', removed: await actions.unlink(request.from, request.to) } satisfies UnlinkResult
    case 'archive':
      return { action: 'archive', changed: await actions.setArchived(request.ids, request.archived), removed: [] } satisfies MutationResult
    case 'delete':
      return { action: 'delete', changed: [], removed: await actions.remove(request.ids) } satisfies MutationResult
    case 'clear-archived':
      return { action: 'clear-archived', changed: [], removed: await actions.clearArchived() } satisfies MutationResult
    case 'move':
      return { action: 'move', changed: [await actions.move(request.id, request.layout)], removed: [] } satisfies MutationResult
    case 'arrange': {
      const options: { centreReserve?: CentreReserve; group?: boolean } = {}
      if (request.centreReserve !== undefined) options.centreReserve = request.centreReserve
      if (request.group !== undefined) options.group = request.group
      return { action: 'arrange', changed: await actions.arrange(options), removed: [] } satisfies MutationResult
    }
  }
}

/**
 * Build the exact route Connection registers; every failure stays inside the
 * envelope. `ready` resolves the store lazily so a storage-open failure is
 * reported on the first request instead of at registration time.
 */
export function createExecuteRoute(ready: () => Promise<WallActions>): FetchRoute {
  return {
    path: EXECUTE_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request: Request): Promise<Response> {
      if (request.method !== 'POST' || new URL(request.url).pathname !== EXECUTE_PATH) return new Response('not found', { status: 404 })
      const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
      if (contentType !== 'application/json') return new Response('content type must be application/json', { status: 415 })
      let body: unknown
      try {
        body = await request.json()
      } catch {
        if (request.signal.aborted) return failure(correlation(body), 'cancelled', 'The request was cancelled before dispatch.')
        return new Response('body is not JSON', { status: 400 })
      }
      if (request.signal.aborted) return failure(correlation(body), 'cancelled', 'The request was cancelled before dispatch.')
      const envelope = envelopeSchema.safeParse(body)
      if (!envelope.success) return failure(correlation(body), 'bad-request', 'Invalid client-request message.')
      const message = envelope.data
      if (message.method !== ENDPOINT) return failure(message.rpcId, 'bad-request', 'RPC method does not match the sticky-wall endpoint.')
      const parsed = requestSchema.safeParse(message.payload)
      if (!parsed.success) {
        const first = parsed.error.issues[0]
        return failure(message.rpcId, 'bad-request', first?.message ?? 'Invalid sticky-wall request.', { issues: parsed.error.issues.slice(0, 4) })
      }
      try {
        request.signal.throwIfAborted()
        return success(message.rpcId, await dispatch(await ready(), parsed.data as WallRequest))
      } catch (error) {
        // A WallError is authored for the user; anything else is a Host fault
        // whose text must not become UI copy (and must not leak backend detail).
        if (error instanceof WallError) return failure(correlation(body), error.code, error.message.slice(0, 2000), error.details)
        if (request.signal.aborted) return failure(correlation(body), 'cancelled', 'The request was cancelled.')
        return failure(correlation(body), 'internal', 'The note wall hit an internal error; check the Host log.')
      }
    },
  }
}

/** Re-export the result envelope type for the Client half's structural mirror. */
export type { WallResult }
