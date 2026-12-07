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
    readonly id: string;
}
/** The Agent face this module reads: the Host's `Agent` carries its Session. */
export interface GrantAgent {
    readonly session: GrantSession;
}
/** The `ctx.sandboxPolicy` face used here. */
export interface WritableRootRegistry {
    registerWritableRoot(session: GrantSession, directory: string): () => void;
}
/** The `ctx.agents` face the caller reads the live registry through. */
export interface AgentRegistryFacility {
    list(): ReadonlyArray<GrantAgent>;
}
/** The payload `agent/created` carries: the announced agent. */
export interface AgentCreatedPayload {
    readonly agent: GrantAgent;
}
/** The Host event surface. A test double may omit `on` entirely. */
export interface AgentEventFacility {
    on?(name: string, listener: (payload: AgentCreatedPayload) => void): unknown;
}
/** Everything {@link grantNotesDirectory} needs, injected so the seam stays testable. */
export interface NotesWriteGrantOptions {
    /** Absolute notes directory. The enforcing host re-validates it on every call. */
    directory: string;
    /**
     * Resolves once the notes directory exists.
     *
     * The grant must not be published before that: the host resolves each extra
     * root to a real, existing directory on every confined call, so a grant that
     * pointed at a directory still being created would break EVERY confined call in
     * that Session with `SANDBOX_INVALID_ROOT` — not just the note ones.
     */
    directoryReady: Promise<unknown>;
    /** The harness's writable-root registry, or `undefined` when writes are not confined. */
    policy: WritableRootRegistry | undefined;
    /**
     * Every live agent right now, read through the Host's registry.
     *
     * A getter rather than a snapshot: the wall can mount before `ctx.agents`
     * activates, and a Session that existed then still has to be enrolled.
     */
    listLiveAgents(): ReadonlyArray<GrantAgent>;
    /** The Host event surface; absent in a test double without events. */
    events: AgentEventFacility | undefined;
    /** Owns every registration's lifetime: the calling plugin's Cordis effect. */
    effect(callback: () => () => void, label: string): unknown;
    /** Reports a rejected registration; a grant must never fail the mount. */
    log(message: string): void;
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
export declare function grantNotesDirectory(options: NotesWriteGrantOptions): void;
