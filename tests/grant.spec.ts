import { describe, expect, it } from 'vitest'
import { grantNotesDirectory } from '../src/grant.js'
import type { AgentCreatedPayload, NotesWriteGrantOptions } from '../src/grant.js'

/** Let the promise chains inside the grant settle. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

interface FakeAgent {
  session: { id: string }
}

interface Harness {
  /** Registrations the fake policy accepted, in order. */
  calls: Array<{ id: string; directory: string }>
  /** Session ids whose registration was released by the plugin teardown. */
  released: string[]
  /** Every `agent/created` listener the module installed. */
  listeners: Array<(payload: AgentCreatedPayload) => void>
  /** Diagnoses the module reported instead of throwing. */
  logs: string[]
  /** The plugin-owned teardown returned by the effect register. */
  teardown: () => void
  options: NotesWriteGrantOptions
}

/**
 * Build the module's inputs with a fake registry that records registrations.
 * @param overrides - fields a test wants to replace.
 * @returns the harness and the options handed to {@link grantNotesDirectory}.
 */
function harness(overrides: Partial<NotesWriteGrantOptions> = {}): Harness {
  const state: Harness = {
    calls: [],
    released: [],
    listeners: [],
    logs: [],
    teardown: () => {},
    options: {} as NotesWriteGrantOptions,
  }
  state.options = {
    directory: '/notes',
    directoryReady: Promise.resolve(),
    policy: {
      registerWritableRoot(session, directory) {
        state.calls.push({ id: session.id, directory })
        const id = session.id
        return () => {
          state.released.push(id)
        }
      },
    },
    listLiveAgents: () => [] as FakeAgent[],
    events: {
      on(name, listener) {
        state.listeners.push(listener)
      },
    },
    effect(callback, label) {
      expect(label).toBe('skillre-sticky-wall notes write grant')
      state.teardown = callback()
      return state.teardown
    },
    log(message) {
      state.logs.push(message)
    },
    ...overrides,
  }
  return state
}

describe('grantNotesDirectory', () => {
  it('does nothing when the deployment does not confine file writes', () => {
    const effects: string[] = []
    // Same Agent object every read, as the Host registry returns.
    const live = { session: { id: 'live' } }
    grantNotesDirectory({
      directory: '/notes',
      directoryReady: Promise.resolve(),
      policy: undefined,
      listLiveAgents: () => [live],
      events: { on: () => { throw new Error('must not listen without a registry') } },
      effect: (_callback, label) => {
        effects.push(label)
        return () => {}
      },
      log: () => {},
    })
    expect(effects).toEqual([])
  })

  it('skips a policy service that predates the registration API', () => {
    const state = harness({ policy: {} as NotesWriteGrantOptions['policy'] })
    grantNotesDirectory(state.options)
    expect(state.listeners).toEqual([])
    expect(state.calls).toEqual([])
  })

  it('enrols the live Sessions at mount and each agent created afterwards', async () => {
    const live = { session: { id: 'live' } }
    const state = harness({ listLiveAgents: () => [live] })
    grantNotesDirectory(state.options)
    expect(state.listeners).toHaveLength(1)

    await settle()
    expect(state.calls).toEqual([{ id: 'live', directory: '/notes' }])

    state.listeners[0]!({ agent: { session: { id: 'later' } } })
    await settle()
    expect(state.calls.map((call) => call.id)).toEqual(['live', 'later'])
    expect(state.calls.every((call) => call.directory === '/notes')).toBe(true)
  })

  it('enrols one Session once even when the event repeats it', async () => {
    const state = harness()
    grantNotesDirectory(state.options)
    const listener = state.listeners[0]!

    // The same Session object arrives twice; enrolment is per Session identity,
    // not per id — a resumed Session is a NEW object and must be granted again.
    const session = { id: 'a' }
    listener({ agent: { session } })
    listener({ agent: { session } })
    await settle()
    expect(state.calls).toEqual([{ id: 'a', directory: '/notes' }])
  })

  it('waits for the notes directory before publishing a grant', async () => {
    let open: (value: unknown) => void = () => {}
    const directoryReady = new Promise((resolve) => {
      open = resolve
    })
    const state = harness({ directoryReady })
    grantNotesDirectory(state.options)
    state.listeners[0]!({ agent: { session: { id: 'early' } } })
    await settle()
    // The host resolves every extra root on every confined call, so a grant that
    // pointed at a directory still being created would fail unrelated calls.
    expect(state.calls).toEqual([])

    open(undefined)
    await settle()
    expect(state.calls).toEqual([{ id: 'early', directory: '/notes' }])
  })

  it('never registers when the notes directory failed to open', async () => {
    const state = harness({ directoryReady: Promise.reject(new Error('ENOENT')) })
    grantNotesDirectory(state.options)
    state.listeners[0]!({ agent: { session: { id: 'a' } } })
    await settle()
    expect(state.calls).toEqual([])
    expect(state.logs).toEqual([])
  })

  it('reports a rejected registration instead of failing the mount', async () => {
    const state = harness({
      policy: {
        registerWritableRoot() {
          throw new Error('SANDBOX_INVALID_ROOT')
        },
      },
    })
    grantNotesDirectory(state.options)
    state.listeners[0]!({ agent: { session: { id: 'a' } } })
    await settle()
    expect(state.logs).toHaveLength(1)
    expect(state.logs[0]).toContain('could not grant the notes directory to session a')
    expect(state.logs[0]).toContain('SANDBOX_INVALID_ROOT')
  })

  it('releases every registration and stops enrolling when the plugin unloads', async () => {
    const live = { session: { id: 'live' } }
    const state = harness({ listLiveAgents: () => [live] })
    grantNotesDirectory(state.options)
    state.listeners[0]!({ agent: { session: { id: 'later' } } })
    await settle()
    expect(state.calls).toHaveLength(2)

    state.teardown()
    // Enrolment order follows the readiness microtasks, so compare the set.
    expect([...state.released].sort()).toEqual(['later', 'live'])

    state.listeners[0]!({ agent: { session: { id: 'after-unload' } } })
    await settle()
    expect(state.calls).toHaveLength(2)
  })
})
