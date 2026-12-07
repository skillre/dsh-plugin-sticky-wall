import { describe, expect, it } from 'vitest'
import { WallError } from '../src/store.js'
import { createExecuteRoute, EXECUTE_PATH } from '../src/transport.js'
import { ENDPOINT, LIMITS, type Link, type Note } from '../src/types.js'

/**
 * Transport contract tests.
 *
 * They drive the exact Fetch route with real `Request` objects, so the envelope
 * validation, the content-type gate, the correlation id and the error mapping
 * are exercised the way Connection's shared Fetch handler will call them.
 */

const store = {
  notes: new Map<string, Note>(),
  /** The graph the snapshot should echo; empty unless a test seeds it. */
  links: [] as Link[],
  /** Absolute directory the notes would live in; the route echoes it back. */
  notesDir: '/tmp/notes',
  /** The Host's directory fingerprint, echoed on `list` and answered by `revision`. */
  revision: 7,
  async revisionOf() {
    return store.revision
  },
  /**
   * One read: the requested notes, the whole-map counts and the revision.
   *
   * The counts are taken over the WHOLE map, not over the filtered projection.
   * This mirrors the store: the double must not be more convenient than the real
   * thing, or a bug in "count what the caller asked for" would pass here.
   */
  async snapshot(includeArchived = false) {
    const all = [...store.notes.values()]
    const archived = all.filter((note) => note.archived).length
    return {
      notes: all.filter((note) => includeArchived || !note.archived),
      counts: { total: all.length, live: all.length - archived, archived },
      links: store.links,
      revision: store.revision,
    }
  },
  async create(input: { body: string }, _id?: string, options?: { centreReserve?: { halfWidth: number; halfHeight: number }; links?: string[] }) {
    store.lastCreateOptions = options
    const note = {
      id: 'n1', title: '', body: input.body, tags: [], color: 'yellow' as const,
      pinned: false, archived: false, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
      layout: null,
    }
    store.notes.set(note.id, note)
    return note
  },
  async update(id: string, patch: Record<string, unknown>) {
    const note = store.notes.get(id)
    if (!note) throw Object.assign(new Error(`No note with id ${JSON.stringify(id)}.`), { code: 'not-found', details: { id } })
    const next = { ...note, ...(patch as Partial<Note>) }
    store.notes.set(id, next)
    return next
  },
  async link(from: string, to: string, label?: string) {
    const link: Link = label === undefined ? { from, to } : { from, to, label }
    store.lastLink = link
    return link
  },
  async unlink(from: string, to: string) {
    store.lastUnlink = { from, to }
    return true
  },
  async setArchived(ids: string[], archived: boolean) {
    return ids.map((id) => ({ ...store.notes.get(id)!, archived }))
  },
  async remove(ids: string[]) {
    for (const id of ids) {
      if (!store.notes.has(id)) throw Object.assign(new Error('missing'), { code: 'not-found' })
    }
    for (const id of ids) store.notes.delete(id)
    return ids
  },
  async clearArchived() {
    return []
  },
  async move(id: string, layout: { x: number; y: number; rotate: number; width: 'sm' | 'md' | 'lg' }) {
    const note = store.notes.get(id)
    if (!note) throw Object.assign(new Error('missing'), { code: 'not-found' })
    const next = { ...note, layout }
    store.notes.set(id, next)
    return next
  },
  async arrange(options?: { centreReserve?: { halfWidth: number; halfHeight: number }; group?: boolean }) {
    store.lastArrangeOptions = options
    return [...store.notes.values()]
  },
  lastCreateOptions: undefined as { centreReserve?: { halfWidth: number; halfHeight: number }; links?: string[] } | undefined,
  lastArrangeOptions: undefined as { centreReserve?: { halfWidth: number; halfHeight: number }; group?: boolean } | undefined,
  lastLink: undefined as Link | undefined,
  lastUnlink: undefined as { from: string; to: string } | undefined,
}

const actions = async () => store

/** Build one request envelope the way the browser RPC caller does. */
function request(payload: unknown, rpcId = 'rpc-1'): Request {
  return new Request(`http://127.0.0.1${EXECUTE_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId, method: ENDPOINT, payload }),
  })
}

async function body(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>
}

describe('sticky-wall transport', () => {
  it('registers one buffered POST route on the shared /api channel', () => {
    const route = createExecuteRoute(actions)
    expect(route.path).toBe('/api/skillre-sticky-wall/execute')
    expect(route.methods).toEqual(['POST'])
    expect(route.requestBody).toBe('buffered')
  })

  it('answers a list request with a correlated success envelope', async () => {
    store.links = []
    const route = createExecuteRoute(actions)
    const response = await route.fetch(request({ action: 'list' }))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const document = await body(response)
    expect(document.type).toBe('server-response')
    expect(document.rpcId).toBe('rpc-1')
    expect(document.result).toMatchObject({ ok: true })
    const result = document.result as { ok: true; value: { links: Link[]; domain: { name: string; version: number } } }
    // The graph rides on the same read as the notes, and the snapshot schema is
    // version 3 now that it carries one.
    expect(result.value.links).toEqual([])
    expect(result.value.domain).toEqual({ name: 'sticky-wall', version: 3 })
  })

  it('echoes the association graph the snapshot returned', async () => {
    store.links = [{ from: 'a', to: 'b', label: 'related' }]
    const route = createExecuteRoute(actions)
    const document = await body(await route.fetch(request({ action: 'list' })))
    const result = document.result as { ok: true; value: { links: Link[] } }
    expect(result.value.links).toEqual([{ from: 'a', to: 'b', label: 'related' }])
    store.links = []
  })

  it('creates an association through the exact route', async () => {
    const route = createExecuteRoute(actions)
    const document = await body(await route.fetch(request({ action: 'link', from: 'a', to: 'b', label: 'related' })))
    expect(document.result).toEqual({
      ok: true,
      value: { action: 'link', link: { from: 'a', to: 'b', label: 'related' } },
    })
    expect(store.lastLink).toEqual({ from: 'a', to: 'b', label: 'related' })
  })

  it('removes an association through the exact route', async () => {
    const route = createExecuteRoute(actions)
    const document = await body(await route.fetch(request({ action: 'unlink', from: 'b', to: 'a' })))
    expect(document.result).toEqual({ ok: true, value: { action: 'unlink', removed: true } })
    expect(store.lastUnlink).toEqual({ from: 'b', to: 'a' })
  })

  it('rejects a link without both endpoints or with an overlong label before dispatch', async () => {
    const route = createExecuteRoute(actions)
    store.lastLink = undefined
    const missing = await body(await route.fetch(request({ action: 'link', from: 'a' })))
    expect(missing.result).toMatchObject({ ok: false, error: { code: 'sticky-wall/bad-request' } })

    const overlong = await body(await route.fetch(request({ action: 'link', from: 'a', to: 'b', label: 'x'.repeat(LIMITS.linkLabel + 1) })))
    expect(overlong.result).toMatchObject({ ok: false, error: { code: 'sticky-wall/bad-request' } })

    const unlinkMissing = await body(await route.fetch(request({ action: 'unlink', from: 'a' })))
    expect(unlinkMissing.result).toMatchObject({ ok: false, error: { code: 'sticky-wall/bad-request' } })
    // Nothing reached the store.
    expect(store.lastLink).toBeUndefined()
  })

  it('maps an association failure onto its stable plugin-owned code', async () => {
    const failing = async () => ({
      ...store,
      async link() { throw new WallError('link-self', 'A note cannot be linked to itself.', { id: 'a' }) },
    })
    const route = createExecuteRoute(failing as never)
    const document = await body(await route.fetch(request({ action: 'link', from: 'a', to: 'a' })))
    expect(document.result).toMatchObject({
      ok: false,
      error: { code: 'sticky-wall/link-self', message: 'A note cannot be linked to itself.', details: { id: 'a' } },
    })
  })

  it('reports the whole-wall counts even when the list excludes archived notes', async () => {
    // The defect this guards: the archived count was derived from the returned
    // notes, which the default request filters — so it was always zero. The
    // route now states the counts itself, counted over every stored note.
    store.notes.clear()
    store.notes.set('live', {
      id: 'live', title: '', body: 'x', tags: [], color: 'yellow', pinned: false, archived: false,
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', layout: null,
    })
    store.notes.set('gone', {
      id: 'gone', title: '', body: 'y', tags: [], color: 'yellow', pinned: false, archived: true,
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', layout: null,
    })
    const route = createExecuteRoute(actions)
    const document = await body(await route.fetch(request({ action: 'list' })))
    const result = document.result as { ok: boolean; value: { notes: Note[]; counts: { total: number; live: number; archived: number }; revision: number } }
    expect(result.ok).toBe(true)
    // The projection really did drop the archived note...
    expect(result.value.notes.map((note) => note.id)).toEqual(['live'])
    // ...while the counts still describe the wall.
    expect(result.value.counts).toEqual({ total: 2, live: 1, archived: 1 })
    // The revision comes from the same read as the notes and counts.
    expect(result.value.revision).toBe(7)
    store.notes.clear()
  })

  it('creates a note through the endpoint', async () => {
    const route = createExecuteRoute(actions)
    const response = await route.fetch(request({ action: 'create', note: { body: 'hello' } }))
    const document = await body(response)
    const result = document.result as { ok: boolean; value: { changed: Note[] } }
    expect(result.ok).toBe(true)
    expect(result.value.changed[0]?.body).toBe('hello')
  })

  it('rejects a wrong content type, a non-JSON body and a mismatched method', async () => {
    const route = createExecuteRoute(actions)
    const wrongType = await route.fetch(new Request(`http://127.0.0.1${EXECUTE_PATH}`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' }))
    expect(wrongType.status).toBe(415)
    const badJson = await route.fetch(new Request(`http://127.0.0.1${EXECUTE_PATH}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' }))
    expect(badJson.status).toBe(400)
    const otherPath = await route.fetch(new Request('http://127.0.0.1/api/other', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }))
    expect(otherPath.status).toBe(404)
  })

  it('keeps a malformed envelope inside the RPC result instead of throwing', async () => {
    const route = createExecuteRoute(actions)
    const response = await route.fetch(new Request(`http://127.0.0.1${EXECUTE_PATH}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'nope', rpcId: 'rpc-2' }),
    }))
    const document = await body(response)
    expect(document.rpcId).toBe('rpc-2')
    expect(document.result).toMatchObject({ ok: false, error: { code: 'sticky-wall/bad-request' } })
  })

  it('rejects an unknown method on the right path', async () => {
    const route = createExecuteRoute(actions)
    const response = await route.fetch(new Request(`http://127.0.0.1${EXECUTE_PATH}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: 'rpc-3', method: 'other', payload: {} }),
    }))
    const document = await body(response)
    expect(document.result).toMatchObject({ ok: false, error: { code: 'sticky-wall/bad-request' } })
  })

  it('validates the payload shape before dispatching', async () => {
    const route = createExecuteRoute(actions)
    for (const payload of [
      {},
      { action: 'nope' },
      { action: 'create' },
      { action: 'create', note: { body: 'x'.repeat(LIMITS.body + 1) } },
      { action: 'create', note: { body: 'ok', color: 'chartreuse' } },
      { action: 'update', id: 'n1', patch: { body: 'x'.repeat(LIMITS.body + 1) } },
      { action: 'archive', ids: [] },
      { action: 'delete', ids: Array.from({ length: LIMITS.bulk + 1 }, (_, index) => `id-${index}`) },
      { action: 'list', extra: true },
    ]) {
      const response = await route.fetch(request(payload, 'rpc-bad'))
      const document = await body(response)
      expect(document.rpcId, JSON.stringify(payload)).toBe('rpc-bad')
      expect(document.result, JSON.stringify(payload)).toMatchObject({ ok: false })
    }
  })

  it('accepts an empty body at the envelope and lets the store judge it', async () => {
    // Clearing the editor and saving must be possible, so `update` accepts an
    // empty body. `create` still requires text, but that is the STORE's rule, not
    // the envelope's: keeping the line here would move a product decision into the
    // transport and make the error code unreachable.
    const route = createExecuteRoute(actions)
    const response = await route.fetch(request({ action: 'update', id: 'n1', patch: { body: '' } }))
    const document = await body(response)
    expect(document.result).toMatchObject({ ok: true })
  })

  it('maps a store failure onto a stable plugin-owned error code', async () => {
    const failing = async () => ({ ...store, async update() { throw new WallError('not-found', 'missing', { id: 'x' }) } })
    const route = createExecuteRoute(failing as never)
    const response = await route.fetch(request({ action: 'update', id: 'x', patch: { body: 'y' } }))
    const document = await body(response)
    expect(document.result).toMatchObject({ ok: false, error: { code: 'sticky-wall/not-found', message: 'missing', details: { id: 'x' } } })
  })

  it('accepts a charset-qualified JSON content type', async () => {
    const route = createExecuteRoute(actions)
    const response = await route.fetch(new Request(`http://127.0.0.1${EXECUTE_PATH}`, {
      method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ type: 'client-request', rpcId: 'rpc-ct', method: ENDPOINT, payload: { action: 'list' } }),
    }))
    const document = await body(response)
    expect(document.result).toMatchObject({ ok: true })
  })

  it('correlates a cancelled request instead of answering with a placeholder id', async () => {
    const route = createExecuteRoute(actions)
    const controller = new AbortController()
    controller.abort()
    const response = await route.fetch(new Request(`http://127.0.0.1${EXECUTE_PATH}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: 'rpc-cancel', method: ENDPOINT, payload: { action: 'list' } }),
      signal: controller.signal,
    }))
    const document = await body(response)
    expect(document.rpcId).toBe('rpc-cancel')
    expect(document.result).toMatchObject({ ok: false, error: { code: 'sticky-wall/cancelled' } })
  })

  it('never leaks raw Host error text for a non-WallError throw', async () => {
    const route = createExecuteRoute(async () => { throw new TypeError('kaboom: internal backend detail') })
    const response = await route.fetch(request({ action: 'list' }, 'rpc-leak'))
    const document = await body(response)
    expect(document.result).toMatchObject({ ok: false, error: { code: 'sticky-wall/internal' } })
    expect(JSON.stringify(document)).not.toContain('kaboom')
  })

  it('reports an unarchive dispatch with the archived flag it was given', async () => {
    const route = createExecuteRoute(actions)
    const response = await route.fetch(request({ action: 'archive', ids: ['n1'], archived: false }))
    const document = await body(response)
    const result = document.result as { ok: boolean; value: { changed: Note[] } }
    expect(result.value.changed[0]?.archived).toBe(false)
  })

  it('moves a card through the exact route and echoes the stored placement', async () => {
    const route = createExecuteRoute(actions)
    await store.create({ body: 'movable' })
    const response = await route.fetch(
      request({ action: 'move', id: 'n1', layout: { x: 88, y: 44, rotate: 2, width: 'lg' } }, 'rpc-move'),
    )
    const document = await body(response)
    const result = document.result as { ok: boolean; value: { changed: Note[] } }
    expect(result.ok).toBe(true)
    expect(result.value.changed[0]?.layout).toEqual({ x: 88, y: 44, rotate: 2, width: 'lg' })
  })

  it('rejects a placement with a non-numeric coordinate before it reaches the store', async () => {
    const route = createExecuteRoute(actions)
    await store.create({ body: 'x' })
    const response = await route.fetch(
      request({ action: 'move', id: 'n1', layout: { x: 'left', y: 0, rotate: 0, width: 'md' } }, 'rpc-bad-move'),
    )
    const document = await body(response)
    expect(document.result).toMatchObject({ ok: false, error: { code: 'sticky-wall/bad-request' } })
  })

  it('clamps a placement outside the world bounds instead of rejecting the drag', async () => {
    // A user can drag a card past the world edge; that must produce a clamped
    // position, not an error toast. The bounds policy lives in the store's
    // clampLayout, so the route accepts any finite number.
    const route = createExecuteRoute(actions)
    await store.create({ body: 'x' })
    const response = await route.fetch(
      request({ action: 'move', id: 'n1', layout: { x: 99_999, y: -99_999, rotate: 90, width: 'md' } }, 'rpc-bound'),
    )
    const document = await body(response)
    expect(document.result).toMatchObject({ ok: true })
  })

  it('still refuses a non-finite placement and an unknown width preset', async () => {
    const route = createExecuteRoute(actions)
    await store.create({ body: 'x' })
    for (const layout of [
      { x: 'left', y: 0, rotate: 0, width: 'md' },
      { x: 0, y: 0, rotate: 0, width: 'huge' },
    ]) {
      const response = await route.fetch(request({ action: 'move', id: 'n1', layout }, 'rpc-bad'))
      const document = await body(response)
      expect(document.result).toMatchObject({ ok: false, error: { code: 'sticky-wall/bad-request' } })
    }
  })

  it('dispatches a tidy request and returns the notes it repacked', async () => {
    const route = createExecuteRoute(actions)
    await store.create({ body: 'a' })
    await store.create({ body: 'b' })
    const response = await route.fetch(request({ action: 'arrange' }, 'rpc-arrange'))
    const document = await body(response)
    const result = document.result as { ok: boolean; value: { changed: Note[] } }
    expect(result.ok).toBe(true)
    expect(Array.isArray(result.value.changed)).toBe(true)
  })

  it('passes the centre reserve through to the store and drops a malformed one', async () => {
    // The reserve is how the Client tells the Host how much world space its
    // centrepiece covers at the current zoom. A malformed one is refused at the
    // wire boundary rather than reaching the packer.
    const route = createExecuteRoute(actions)
    const reserve = { halfWidth: 412.5, halfHeight: 170 }
    await route.fetch(request({ action: 'arrange', centreReserve: reserve }, 'rpc-arrange'))
    expect(store.lastArrangeOptions).toEqual({ centreReserve: reserve })
    await route.fetch(request({ action: 'create', note: { body: 'hi' }, centreReserve: reserve }, 'rpc-create'))
    expect(store.lastCreateOptions).toEqual({ centreReserve: reserve })
    // A non-finite half-extent is not clampable, so the envelope is rejected.
    const bad = await route.fetch(request({ action: 'arrange', centreReserve: { halfWidth: 'wide', halfHeight: 1 } }, 'rpc-bad'))
    const document = await body(bad)
    expect(document.result).toMatchObject({ ok: false, error: { code: 'sticky-wall/bad-request' } })
  })

  it('passes create links and the grouped tidy flag through to the store', async () => {
    const route = createExecuteRoute(actions)
    await route.fetch(request({ action: 'create', note: { body: 'related' }, links: ['a', 'b'] }, 'rpc-create-links'))
    expect(store.lastCreateOptions).toEqual({ links: ['a', 'b'] })

    await route.fetch(request({ action: 'arrange', group: true }, 'rpc-group'))
    expect(store.lastArrangeOptions).toEqual({ group: true })

    // The array is bounded at the wire boundary; a link-picker cannot send an
    // unbounded create in one request.
    const tooMany = await body(await route.fetch(request({
      action: 'create',
      note: { body: 'x' },
      links: Array.from({ length: LIMITS.linksPerNote + 1 }, (_, index) => `n${index}`),
    }, 'rpc-too-many-links')))
    expect(tooMany.result).toMatchObject({ ok: false, error: { code: 'sticky-wall/bad-request' } })
  })

  it('reports a storage-open failure on the first request instead of at registration', async () => {
    const route = createExecuteRoute(async () => { throw new Error('domain failed to open') })
    expect(() => createExecuteRoute(async () => { throw new Error('x') })).not.toThrow()
    const response = await route.fetch(request({ action: 'list' }))
    const document = await body(response)
    expect(document.result).toMatchObject({ ok: false, error: { code: 'sticky-wall/internal' } })
    expect(JSON.stringify(document)).not.toContain('domain failed to open')
  })
})
