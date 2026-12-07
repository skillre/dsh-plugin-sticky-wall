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
export function grantNotesDirectory(options) {
    const registry = options.policy;
    // `policy` doubles as the feature check: no fence, or an older service with no
    // registration method, means there is nothing to grant and nothing to log.
    if (registry?.registerWritableRoot === undefined)
        return;
    const releases = new Map();
    let closed = false;
    const grant = (agent) => {
        const session = agent?.session;
        if (closed || session === undefined || releases.has(session))
            return;
        const enrol = () => {
            if (closed || releases.has(session))
                return;
            try {
                releases.set(session, registry.registerWritableRoot(session, options.directory));
            }
            catch (error) {
                options.log(`could not grant the notes directory to session ${session.id}: ${error instanceof Error ? error.message : String(error)}`);
            }
        };
        // A rejection means the notes directory never opened; the caller already
        // reported that once, and registering a directory nobody could read would
        // only turn every later confined call into a failure.
        void options.directoryReady.then(enrol, () => { });
    };
    const sweep = () => {
        for (const agent of options.listLiveAgents())
            grant(agent);
    };
    options.events?.on?.('agent/created', (payload) => {
        // The event may be the first moment `ctx.agents` is readable, and an agent
        // created before this plugin mounted never announces itself again; a sweep
        // is idempotent, so both cases converge.
        sweep();
        grant(payload?.agent);
    });
    // Agents already live at mount (a hot reload, or a profile that loads the wall
    // late) never emit the event, so take a first pass once the directory exists.
    void options.directoryReady.then(sweep, () => { });
    options.effect(() => () => {
        closed = true;
        for (const release of releases.values())
            release();
        releases.clear();
    }, 'skillre-sticky-wall notes write grant');
}
