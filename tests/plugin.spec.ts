import { describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as plugin from '../src/index.js'
import { Config, resolveConfig } from '../src/config.js'

describe('@skillre/dsh-plugin-sticky-wall', () => {
  it('exports the Cordis function-plugin contract', () => {
    expect(plugin.name).toBe('skillre-sticky-wall')
    expect(plugin.apply).toBeTypeOf('function')
    expect('default' in plugin).toBe(false)
  })

  it('declares only the connection service as a hard dependency', () => {
    // `storageDomain` became OPTIONAL in 0.8.0: notes live on disk, and the domain
    // is opened only when a 0.7.x install needs migrating. Declaring it required
    // would refuse to mount on a profile that never had it.
    expect(plugin.inject).toEqual(['connection'])
  })

  it('resolves declared config defaults and rejects an out-of-range cap', () => {
    expect(resolveConfig({})).toEqual({ notesDir: '', maxNotes: 400, enableAgentTool: true, seedWelcomeNote: true })
    expect(resolveConfig({ maxNotes: 3, enableAgentTool: false }).maxNotes).toBe(3)
    // Schemastery's schema callable rejects a value outside the declared range.
    expect(() => (Config as unknown as (value: unknown) => unknown)({ maxNotes: 0 })).toThrow()
  })

  it('fails loudly instead of mounting without its required services', () => {
    const effects: string[] = []
    const ctx = { effect: (callback: () => unknown, label?: string) => { effects.push(label ?? ''); return callback() }, get: () => undefined }
    expect(() => (plugin.apply as (context: unknown, config?: unknown) => void)(ctx)).toThrow(/Connection exact Fetch-route registry/)
    expect(effects).toEqual([])
  })

  it('registers the model-facing tool when the tools service exists, and skips it otherwise', async () => {
    const definitions: Array<{ name: string; description: string; parameters: Record<string, unknown>; timeoutMs?: number }> = []
    const store = {
      table: () => ({ get: () => undefined, entries: () => [][Symbol.iterator](), keys: () => [][Symbol.iterator](), get size() { return 0 }, put: async () => {}, update: async () => undefined, delete: async () => false }),
      async close() {},
    }
    const makeContext = (withTools: boolean) => ({
      logger: { error: () => {} },
      get: (key: string) => {
        if (key === 'connection') return { fetch: { register: () => async () => {} } }
        if (key === 'storageDomain') return { open: async () => store }
        if (key === 'tools' && withTools) return { register: (definition: never) => { definitions.push(definition); return () => {} } }
        return undefined
      },
      effect: (callback: () => unknown) => { const dispose = callback(); return typeof dispose === 'function' ? dispose : () => {} },
    })
    ;(plugin.apply as (context: unknown, config?: unknown) => void)(makeContext(true), {})
    expect(definitions).toHaveLength(1)
    const definition = definitions[0]!
    expect(definition.name).toBe('sticky_wall')
    expect(definition.timeoutMs).toBe(20_000)
    const properties = definition.parameters.properties as Record<string, { enum?: string[] }>
    expect(properties.action?.enum).toEqual(['list', 'read', 'create', 'update', 'move', 'archive', 'delete', 'clear-archived', 'arrange', 'link', 'unlink', 'links'])
    expect((definition.parameters as { required: string[] }).required).toEqual(['action'])

    definitions.length = 0
    ;(plugin.apply as (context: unknown, config?: unknown) => void)(makeContext(false), {})
    expect(definitions).toHaveLength(0)
  })

  it('honours enableAgentTool:false and never registers the tool', () => {
    const definitions: string[] = []
    const ctx = {
      logger: { error: () => {} },
      get: (key: string) => {
        if (key === 'connection') return { fetch: { register: () => async () => {} } }
        if (key === 'storageDomain') return { open: async () => ({ table: () => ({}), close: async () => {} }) }
        if (key === 'tools') return { register: (definition: { name: string }) => { definitions.push(definition.name); return () => {} } }
        return undefined
      },
      effect: (callback: () => unknown) => { const dispose = callback(); return typeof dispose === 'function' ? dispose : () => {} },
    }
    ;(plugin.apply as (context: unknown, config?: unknown) => void)(ctx, { enableAgentTool: false })
    expect(definitions).toEqual([])
  })


  it('relates notes through the agent tool and reports the graph on read', async () => {
    interface ToolDefinition {
      name: string
      parameters: Record<string, unknown>
      output: {
        schema: Record<string, unknown>
        render(args: unknown, value: unknown): Array<{ type: 'text'; text: string }>
      }
      isConcurrencySafe(args: unknown): boolean
      execute(args: unknown, execution: { signal: AbortSignal }): Promise<Record<string, unknown>>
    }
    const definitions: ToolDefinition[] = []
    const notesDir = await mkdtemp(join(tmpdir(), 'sw-tool-links-'))
    const ctx = {
      logger: { error: () => {}, warn: () => {} },
      get: (key: string) => {
        if (key === 'connection') return { fetch: { register: () => async () => {} } }
        if (key === 'tools') {
          return {
            register: (definition: ToolDefinition) => {
              definitions.push(definition)
              return () => {}
            },
          }
        }
        return undefined
      },
      effect: (callback: () => unknown) => {
        const dispose = callback()
        return typeof dispose === 'function' ? dispose : () => {}
      },
    }
    try {
      ;(plugin.apply as (context: unknown, config?: unknown) => void)(ctx, { notesDir, seedWelcomeNote: false })
      expect(definitions).toHaveLength(1)
      const tool = definitions[0]!
      const exec = (args: Record<string, unknown>) => tool.execute(args, { signal: new AbortController().signal })
      const render = (value: unknown): string => tool.output.render({}, value)[0]!.text

      const first = await exec({ action: 'create', body: 'first' })
      const second = await exec({ action: 'create', body: 'second', title: 'Second' })
      const firstId = (first.note as { id: string }).id
      const secondId = (second.note as { id: string }).id

      const linked = await exec({ action: 'link', from: firstId, to: secondId, label: 'related' })
      expect(linked.link).toEqual({ from: firstId, to: secondId, label: 'related' })
      expect(linked.notes).toContainEqual({ id: secondId, title: 'Second' })
      expect(render(linked)).toContain('"Second"')

      // `read` is the agent's way back from a note to what it is related to.
      const read = await exec({ action: 'read', id: firstId })
      expect(read.links).toEqual([{ id: secondId, title: 'Second', label: 'related' }])
      expect(render(read)).toContain('Linked notes (1)')

      const graph = await exec({ action: 'links' })
      expect(graph.links).toEqual([{ from: firstId, to: secondId, label: 'related' }])
      expect(render(graph)).toContain('"Second"')

      // A per-note listing shows just that note's edges, with the note's id in
      // the heading so the model can tell the two views apart.
      const incident = await exec({ action: 'links', id: firstId })
      expect(incident.links).toHaveLength(1)
      expect(render(incident)).toContain(firstId)

      // Idempotent removal, and the second attempt reports nothing removed.
      expect(await exec({ action: 'unlink', from: firstId, to: secondId })).toMatchObject({ removed: true })
      expect(await exec({ action: 'unlink', from: firstId, to: secondId })).toMatchObject({ removed: false })
      expect((await exec({ action: 'links' })).links).toEqual([])

      // Creating a note with a requested relation anchors it and writes the
      // edge in one tool call; grouped tidy then reports the mode it used.
      const third = await exec({ action: 'create', body: 'third', links: [firstId] })
      const thirdId = (third.note as { id: string }).id
      expect((await exec({ action: 'links' })).links).toEqual([{ from: thirdId, to: firstId }])
      const arranged = await exec({ action: 'arrange', group: true })
      expect(arranged.grouped).toBe(true)
      expect(render(arranged)).toContain('related clusters')

      // A write changes the wall; it is not concurrency-safe. A read is.
      expect(tool.isConcurrencySafe({ action: 'link' })).toBe(false)
      expect(tool.isConcurrencySafe({ action: 'unlink' })).toBe(false)
      expect(tool.isConcurrencySafe({ action: 'links' })).toBe(true)
    } finally {
      await rm(notesDir, { recursive: true, force: true })
    }
  })
  it('grants every agent Session write access to the notes directory', async () => {
    // The wall hands out each note's real path, so an agent revises prose with
    // the file tools; under `workspace-write` that write is denied unless the
    // Host's shared sandbox policy is told about this directory.
    const registrations: Array<{ id: string; directory: string }> = []
    // One Agent object per live agent, as the Host registry returns it.
    const liveAgent = { session: { id: 'live-session' } }
    const listeners: Array<(payload: { agent: { session: { id: string } } }) => void> = []
    const notesDir = await mkdtemp(join(tmpdir(), 'sw-grant-'))
    const ctx = {
      logger: { error: () => {}, warn: () => {} },
      get: (key: string) => {
        if (key === 'connection') return { fetch: { register: () => async () => {} } }
        if (key === 'sandboxPolicy') {
          return {
            registerWritableRoot: (session: { id: string }, directory: string) => {
              registrations.push({ id: session.id, directory })
              return () => {}
            },
          }
        }
        if (key === 'agents') return { list: () => [liveAgent] }
        return undefined
      },
      on: (name: string, listener: (payload: { agent: { session: { id: string } } }) => void) => {
        listeners.push(listener)
        return () => {}
      },
      effect: (callback: () => unknown) => {
        const dispose = callback()
        return typeof dispose === 'function' ? dispose : () => {}
      },
    }
    /** Wait for the notes directory to open and its grant to be published. */
    const waitFor = async (predicate: () => boolean): Promise<void> => {
      for (let attempt = 0; attempt < 200 && !predicate(); attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
    }
    ;(plugin.apply as (context: unknown, config?: unknown) => void)(ctx, { enableAgentTool: false, notesDir })
    await waitFor(() => registrations.length === 1)
    expect(registrations).toEqual([{ id: 'live-session', directory: notesDir }])

    listeners[0]!({ agent: { session: { id: 'next-session' } } })
    await waitFor(() => registrations.length === 2)
    expect(registrations.map((entry) => entry.id)).toEqual(['live-session', 'next-session'])
  })

  it('registers the route, opens the notes directory and releases it on disposal', async () => {
    const disposers: Array<() => void> = []
    const routes: Array<{ path: string }> = []
    const logs: string[] = []
    const ctx = {
      logger: { error: (message: string) => { logs.push(message) }, warn: (message: string) => { logs.push(message) } },
      get: (key: string) => {
        if (key === 'connection') return { fetch: { register: (route: { path: string }) => { routes.push(route); return async () => {} } } }
        return undefined
      },
      effect: (callback: () => unknown) => {
        const dispose = callback()
        if (typeof dispose === 'function') disposers.push(dispose as () => void)
        return () => {}
      },
    }
    // An explicit directory: an empty `notesDir` means "follow the DSH home", and
    // a test must never aim at the developer's real notes directory.
    const notesDir = await mkdtemp(join(tmpdir(), 'sw-plugin-'))
    ;(plugin.apply as (context: unknown, config?: unknown) => void)(ctx, { enableAgentTool: false, notesDir })
    // The route is registered synchronously; the directory is opened lazily, so a
    // filesystem failure surfaces on the first request instead of at mount time.
    expect(routes.map((route) => route.path)).toEqual(['/api/skillre-sticky-wall/execute'])
    // Let the open promise settle, then dispose the Fiber. Nothing should throw,
    // and no error should have been logged for an ordinary open.
    await new Promise((resolve) => setTimeout(resolve, 0))
    for (const dispose of disposers.reverse()) dispose()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(logs.filter((line) => line.startsWith('sticky-wall: notes directory failed'))).toEqual([])
  })
})
