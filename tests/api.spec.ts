import { describe, expect, it } from 'vitest'
import { ActionError, createApi } from '../src/client/api.js'
import type { ClientConnectionLike, RpcResult } from '../src/client/contracts.js'
import { ENDPOINT } from '../src/types.js'

/**
 * The Client API is the only place a Host answer is turned into a typed value.
 *
 * Two things matter here and neither is visible from the wall component: a
 * missing or malformed `links` field must degrade to "no lines" rather than
 * failing the whole reload, and an association write must carry exactly the
 * request the Host validates.
 */

interface Call {
  channel: string
  endpoint: string
  payload: Record<string, unknown>
}

/** Build one connection double that answers through `handler`. */
function makeConnection(handler: (payload: Record<string, unknown>) => RpcResult<unknown>): {
  connection: ClientConnectionLike
  calls: Call[]
} {
  const calls: Call[] = []
  const connection: ClientConnectionLike = {
    rpc: {
      call: async <T>(channel: string, endpoint: string, payload: unknown): Promise<RpcResult<T>> => {
        const recorded = payload as Record<string, unknown>
        calls.push({ channel, endpoint, payload: recorded })
        return handler(recorded) as RpcResult<T>
      },
    },
  }
  return { connection, calls }
}

const lifetime = new AbortController().signal

/** The snapshot shape a healthy Host sends, before a test overrides a field. */
function snapshot(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    notes: [],
    counts: { total: 0, live: 0, archived: 0 },
    links: [],
    revision: 3,
    notesDir: '/tmp/notes',
    domain: { name: 'sticky-wall', version: 3 },
    ...overrides,
  }
}

describe('client wall api', () => {
  it('sends a list request on the plugin endpoint and keeps the association graph', async () => {
    const { connection, calls } = makeConnection(() => ({
      ok: true,
      value: snapshot({ links: [{ from: 'a', to: 'b', label: 'related' }] }),
    }))
    const api = createApi(connection, lifetime)
    const value = await api.list(false, 'pinned')

    expect(calls).toEqual([{ channel: '/api', endpoint: ENDPOINT, payload: { action: 'list', includeArchived: false, sort: 'pinned' } }])
    expect(value.links).toEqual([{ from: 'a', to: 'b', label: 'related' }])
  })

  it('degrades a missing, malformed or older snapshot to an empty graph', async () => {
    const { connection } = makeConnection(() => ({ ok: true, value: snapshot({ links: undefined, linksError: undefined }) }))
    const api = createApi(connection, lifetime)
    const value = await api.list(true, 'updated')
    expect(value.links).toEqual([])
    expect(value.linksError).toBeUndefined()
  })

  it('keeps a non-empty linksError token and drops a non-string one', async () => {
    const withError = makeConnection(() => ({ ok: true, value: snapshot({ linksError: 'malformed' }) }))
    expect((await createApi(withError.connection, lifetime).list(true, 'pinned')).linksError).toBe('malformed')

    const withJunk = makeConnection(() => ({ ok: true, value: snapshot({ linksError: { broken: true } }) }))
    expect((await createApi(withJunk.connection, lifetime).list(true, 'pinned')).linksError).toBeUndefined()

    const withEmpty = makeConnection(() => ({ ok: true, value: snapshot({ linksError: '' }) }))
    expect((await createApi(withEmpty.connection, lifetime).list(true, 'pinned')).linksError).toBeUndefined()
  })

  it('sends a link request with its optional label and returns the stored edge', async () => {
    const link = { from: 'a', to: 'b', label: 'related' }
    const { connection, calls } = makeConnection(() => ({ ok: true, value: { action: 'link', link } }))
    const api = createApi(connection, lifetime)

    await expect(api.link('a', 'b', 'related', lifetime)).resolves.toEqual(link)
    expect(calls).toEqual([
      { channel: '/api', endpoint: ENDPOINT, payload: { action: 'link', from: 'a', to: 'b', label: 'related' } },
    ])
  })

  it('omits an absent label rather than sending undefined', async () => {
    const { connection, calls } = makeConnection(() => ({ ok: true, value: { action: 'link', link: { from: 'a', to: 'b' } } }))
    const api = createApi(connection, lifetime)
    await api.link('a', 'b', undefined, lifetime)

    const payload = calls[0]?.payload ?? {}
    expect(payload).toEqual({ action: 'link', from: 'a', to: 'b' })
    expect('label' in payload).toBe(false)
  })

  it('rejects an association response that carries no edge', async () => {
    const { connection } = makeConnection(() => ({ ok: true, value: { action: 'link' } }))
    const api = createApi(connection, lifetime)
    await expect(api.link('a', 'b', undefined, lifetime)).rejects.toMatchObject({ code: 'invalid-response' })
  })

  it('sends an unlink request and reports whether an edge was removed', async () => {
    const removed = makeConnection(() => ({ ok: true, value: { action: 'unlink', removed: true } }))
    const { connection, calls } = removed
    const api = createApi(connection, lifetime)
    await expect(api.unlink('b', 'a', lifetime)).resolves.toBe(true)
    expect(calls[0]?.payload).toEqual({ action: 'unlink', from: 'b', to: 'a' })

    const missing = makeConnection(() => ({ ok: true, value: { action: 'unlink', removed: false } }))
    await expect(createApi(missing.connection, lifetime).unlink('a', 'b', lifetime)).resolves.toBe(false)
  })

  it('rejects an unlink response without a boolean verdict', async () => {
    const { connection } = makeConnection(() => ({ ok: true, value: { action: 'unlink', removed: 'yes' } }))
    await expect(createApi(connection, lifetime).unlink('a', 'b', lifetime)).rejects.toMatchObject({ code: 'invalid-response' })
  })

  it('sends create-links and grouped-tidy options', async () => {
    const createdNote = {
      id: 'n1', title: '', body: 'new', tags: [], color: 'yellow', pinned: false, archived: false,
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', layout: null,
    }
    const { connection, calls } = makeConnection((payload) => {
      if (payload.action === 'create') return { ok: true, value: { action: 'create', changed: [createdNote], removed: [] } }
      return { ok: true, value: { action: 'arrange', changed: [], removed: [] } }
    })
    const api = createApi(connection, lifetime)
    const reserve = { halfWidth: 400, halfHeight: 200 }
    await api.create({ body: 'new' }, lifetime, { links: ['a', 'b'], centreReserve: reserve })
    await api.arrange(lifetime, { group: true })

    expect(calls[0]?.payload).toEqual({
      action: 'create',
      note: { body: 'new' },
      centreReserve: reserve,
      links: ['a', 'b'],
    })
    expect(calls[1]?.payload).toEqual({ action: 'arrange', group: true })
  })

  it('surfaces a Host failure as an ActionError with the Host code and details', async () => {
    const { connection } = makeConnection(() => ({
      ok: false,
      error: { code: 'sticky-wall/link-limit', message: 'too many edges', details: { kind: 'links' } },
    }))
    const api = createApi(connection, lifetime)
    await expect(api.link('a', 'b', undefined, lifetime)).rejects.toEqual(
      expect.objectContaining({ code: 'sticky-wall/link-limit', message: 'too many edges', details: { kind: 'links' } }) as ActionError,
    )
  })
})
