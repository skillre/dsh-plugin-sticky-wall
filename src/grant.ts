/**
 * Let every live agent Session write the notes directory.
 *
 * The wall hands the model each note's real `.md` path, so the natural way to
 * revise a note's prose is the file tools — and those obey the deployment's file
 * sandbox. A Session started in some other working directory runs under
 * `workspace-write`, whose writable set is that Session's own working directory;
 * an `edit` of `<DSH_HOME>/sticky-notes/<id>.md` comes back as
 * `FS_SANDBOX_DENIED`, and the only way through is a one-shot escalation that
 * asks the user — every time, because DSH deliberately grants no "remember this
 * directory" rule (`dsh-user-approval` has no allow-always outcome and no grant
 * store). That is the friction this module removes, without widening the sandbox
 * for anything but this one directory.
 *
 * `ctx.sandboxPolicy.registerWritableRoot(session, directory)` is the supported
 * seam: it adds one physical directory to ONE live Session's `workspace-write`
 * permissions and returns the disposer for exactly that registration. Grants are
 * per Session and never inherited, so this module enrols each one it can see:
 * the live agents at mount, and every `agent/created` after that. A fresh
 * Session, a resumed one and a forked one all arrive through that same event,
 * which is why enrolment is keyed by Session and is idempotent.
 *
 * Everything here is optional on purpose. A composition that mounts no
 * `sandboxPolicy` (an unfenced `fs-local`) or an older DSH whose policy service
 * has no registration method has nothing to grant; the wall still works and a
 * direct file edit stays confined exactly as before.
 */

/** The Session face registration needs: a stable identity and nothing more. */
export interface GrantSession {
  readonly id: string
}

/** The Agent face this module reads: the Host's `Agent` carries its Session. */
export interface GrantAgent {
  readonly session: GrantSession
}

/** The `ctx.sandboxPolicy` face used here. */
export interface WritableRootRegistry {
  registerWritableRoot(session: GrantSession, directory: string): () => void
}

/** The `ctx.agents` face the caller reads the live registry through. */
export interface AgentRegistryFacility {
  list(): ReadonlyArray<GrantAgent>
}

/** The payload `agent/created` carries: the announced agent. */
export interface AgentCreatedPayload {
  readonly agent: GrantAgent
}

/** The Host event surface. A test double may omit `on` entirely. */
export interface AgentEventFacility {
  on?(name: string, listener: (payload: AgentCreatedPayload) => void): unknown
}

/** Everything {@link grantNotesDirectory} needs, injected so the seam stays testable. */
export interface NotesWriteGrantOptions {
  /** Absolute notes directory. The enforcing host re-validates it on every call. */
  directory: string
  /**
   * Resolves once the notes directory exists.
   *
   * The grant must not be published before that: the host resolves each extra
   * root to a real, existing directory on every confined call, so a grant that
   * pointed at a directory still being created would break EVERY confined call in
   * that Session with `SANDBOX_INVALID_ROOT` — not just the note ones.
   */
  directoryReady: Promise<unknown>
  /** The harness's writable-root registry, or `undefined` when writes are not confined. */
  policy: WritableRootRegistry | undefined
  /**
   * Every live agent right now, read through the Host's registry.
   *
   * A getter rather than a snapshot: the wall can mount before `ctx.agents`
   * activates, and a Session that existed then still has to be enrolled.
   */
  listLiveAgents(): ReadonlyArray<GrantAgent>
  /** The Host event surface; absent in a test double without events. */
  events: AgentEventFacility | undefined
  /** Owns every registration's lifetime: the calling plugin's Cordis effect. */
  effect(callback: () => () => void, label: string): unknown
  /** Reports a rejected registration; a grant must never fail the mount. */
  log(message: string): void
}

/**
 * Enrol every agent Session, now and as it appears, in writing the notes
 * directory.
 *
 * Registrations are released together when the calling plugin unloads. The
 * surviving map holds one Session reference per enrolled Session; a closed
 * Session is dropped from the registry's own bookkeeping by its WeakMap, and the
 * handful of small records left here die with the plugin.
 * @param options - the registry, the readiness gate, and the lifetime hooks.
 */
export function grantNotesDirectory(options: NotesWriteGrantOptions): void {
  const registry = options.policy
  // `policy` doubles as the feature check: no fence, or an older service with no
  // registration method, means there is nothing to grant and nothing to log.
  if (registry?.registerWritableRoot === undefined) return

  const releases = new Map<GrantSession, () => void>()
  let closed = false

  const grant = (agent: GrantAgent | undefined): void => {
    const session = agent?.session
    if (closed || session === undefined || releases.has(session)) return
    const enrol = (): void => {
      if (closed || releases.has(session)) return
      try {
        releases.set(session, registry.registerWritableRoot(session, options.directory))
      } catch (error) {
        options.log(`could not grant the notes directory to session ${session.id}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    // A rejection means the notes directory never opened; the caller already
    // reported that once, and registering a directory nobody could read would
    // only turn every later confined call into a failure.
    void options.directoryReady.then(enrol, () => {})
  }

  const sweep = (): void => {
    for (const agent of options.listLiveAgents()) grant(agent)
  }

  options.events?.on?.('agent/created', (payload) => {
    // The event may be the first moment `ctx.agents` is readable, and an agent
    // created before this plugin mounted never announces itself again; a sweep
    // is idempotent, so both cases converge.
    sweep()
    grant(payload?.agent)
  })

  // Agents already live at mount (a hot reload, or a profile that loads the wall
  // late) never emit the event, so take a first pass once the directory exists.
  void options.directoryReady.then(sweep, () => {})

  options.effect(() => () => {
    closed = true
    for (const release of releases.values()) release()
    releases.clear()
  }, 'skillre-sticky-wall notes write grant')
}
