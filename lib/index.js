/**
 * Host entry of the sticky wall.
 *
 * Ownership split: this half owns the durable notes (one `.md` file per note on
 * disk) and the Connection route the Client renders from; the Client half owns
 * only view state. Everything registered here — the optional domain migration,
 * the exact Fetch route, the optional agent tool, and the notes-directory write
 * grant for live agent Sessions — belongs to this plugin's Fiber, so stopping or
 * updating the row releases all of them with no residue.
 */
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { Config, resolveConfig, resolveNotesDir } from './config.js';
import { grantNotesDirectory } from './grant.js';
import { StickyWallStore } from './store.js';
import { createExecuteRoute } from './transport.js';
import { COLORS, LEGACY_DOMAIN_NAME, LEGACY_DOMAIN_VERSION, LIMITS, WIDTHS } from './types.js';
export { Config, StickyWallStore };
export const name = 'skillre-sticky-wall';
/**
 * Required services.
 *
 * `connection` provides the authenticated Client route and is a hard dependency:
 * without it the wall could never be reached, so mounting should fail loudly.
 *
 * `storageDomain` is deliberately NOT listed. Notes live on disk now, and the
 * domain is consulted only when a 0.7.x install still needs migrating, so it is
 * read through `ctx.get()` and its absence is a normal, supported state (a fresh
 * install has nothing to migrate).
 */
export const inject = ['connection'];
/** Read an optional Cordis service without declaring it required. */
function service(ctx, key) {
    return ctx.get(key);
}
/**
 * The record schema the legacy domain validates every stored note against.
 *
 * This MUST be a real schema. `storageDomain` runs
 * `tableSpec.valueSchema.parse(raw)` on every record while opening the domain,
 * so declaring the table as a bare `{}` makes `valueSchema` undefined, throws on
 * the first record, and — because the spec asks for `invalidRecords:
 * 'backup-and-skip'` — makes the backend move EVERY note aside as
 * `<id>.json.bak.<stamp>` and treat it as absent. That is exactly what shipped
 * in 0.8.0: the migration reported zero notes, seeded a welcome note, and the
 * user's wall appeared empty while the data sat renamed on disk.
 *
 * It is deliberately permissive (`passthrough`, every field optional) because
 * its job is to LOAD a retired format, not to police it: a record missing a
 * field must still migrate with a sane default rather than be quarantined.
 */
const LegacyNoteSchema = z
    .object({
    id: z.string().min(1),
    title: z.string().optional(),
    body: z.string().optional(),
    tags: z.array(z.string()).optional(),
    color: z.string().optional(),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
    layout: z
        .object({
        x: z.number(),
        y: z.number(),
        rotate: z.number(),
        width: z.string(),
    })
        .nullable()
        .optional(),
})
    .passthrough();
/**
 * Drain a 0.7.x install's storage-domain notes so they can be migrated.
 *
 * The domain's `notes` table is the ONLY thing read here: the migration writes
 * `.md` files and never writes back, so a failed migration leaves the legacy
 * records untouched and the next start retries. The handle is always closed,
 * even when reading throws, because an open domain reserves its name for the
 * whole process.
 */
async function readLegacyNotes(facility) {
    const domain = await facility.open({
        name: LEGACY_DOMAIN_NAME,
        version: LEGACY_DOMAIN_VERSION,
        layout: 'per-record',
        // `backup-and-skip` is kept: it is the only accepted value, and with a real
        // schema it now means what it was meant to mean — one genuinely corrupt
        // record is set aside instead of sinking the whole migration.
        invalidRecords: 'backup-and-skip',
        tables: { notes: { valueSchema: LegacyNoteSchema } },
    });
    try {
        const notes = [];
        for (const [key, value] of domain.table('notes').entries()) {
            const record = value;
            if (record === null || typeof record !== 'object')
                continue;
            const stamp = new Date().toISOString();
            notes.push({
                // The storage key IS the note id; trust it over a disagreeing field so a
                // half-written record still migrates under the identity the wall stored.
                id: typeof record.id === 'string' && record.id !== '' ? record.id : key,
                title: typeof record.title === 'string' ? record.title : '',
                body: typeof record.body === 'string' ? record.body : '',
                tags: Array.isArray(record.tags) ? record.tags.map(String) : [],
                color: COLORS.includes(String(record.color)) ? record.color : 'yellow',
                pinned: record.pinned === true,
                archived: record.archived === true,
                createdAt: typeof record.createdAt === 'string' ? record.createdAt : stamp,
                updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : stamp,
                layout: record.layout === null || record.layout === undefined
                    ? null
                    : {
                        x: Number(record.layout.x) || 0,
                        y: Number(record.layout.y) || 0,
                        rotate: Number(record.layout.rotate) || 0,
                        width: WIDTHS.includes(String(record.layout.width))
                            ? record.layout.width
                            : 'md',
                    },
            });
        }
        return notes;
    }
    finally {
        await domain.close();
    }
}
/**
 * The directory a 0.7.x install's storage domain wrote its records into.
 *
 * It sits beside the notes directory, under the same DSH home, so it is derived
 * rather than configured: `<DSH_HOME>/storages/<domain name>/notes`. The recovery
 * path uses it to find the `<id>.json.bak.<stamp>` files a broken 0.8.0 run left
 * behind.
 *
 * The home is ONE `dirname` up, not two. `notesDir` is `<DSH_HOME>/sticky-notes`,
 * so a second `dirname` stripped `.dsh` as well and produced
 * `<parent-of-home>/storages/...` — a path that never exists. The recovery then
 * hit ENOENT, reported `already-present`, and left every user's quarantined notes
 * stranded: the whole recovery path was dead code in the shipped configuration.
 */
function legacyNotesDirOf(notesDir) {
    const home = dirname(notesDir);
    return join(home, 'storages', LEGACY_DOMAIN_NAME, 'notes');
}
/**
 * Read the endpoint titles a tool result carries.
 *
 * Deliberately permissive: a malformed/older result must still render the ids,
 * so an unknown title is simply absent rather than an error. Keys are note ids,
 * values are titles ('' when the note has none or could not be read).
 */
function linkTitles(raw) {
    const titles = new Map();
    if (!Array.isArray(raw))
        return titles;
    for (const entry of raw) {
        if (typeof entry !== 'object' || entry === null)
            continue;
        const record = entry;
        if (typeof record.id !== 'string')
            continue;
        titles.set(record.id, typeof record.title === 'string' ? record.title : '');
    }
    return titles;
}
/** Describe one endpoint for the model: `"Title" (id)`, or just the id. */
function endpointText(id, titles) {
    const title = titles.get(id);
    return title !== undefined && title !== '' ? `"${title}" (${id})` : id;
}
/** Model-facing text for one tool result; short, deterministic and readable. */
function renderWall(value) {
    const data = (value ?? {});
    const action = typeof data.action === 'string' ? data.action : 'result';
    if (action === 'list') {
        const notes = Array.isArray(data.notes) ? data.notes : [];
        if (notes.length === 0)
            return 'The note wall is empty.';
        const lines = notes.map((note) => {
            const pin = note.pinned ? '📌 ' : '';
            const tags = note.tags.length > 0 ? ` [${note.tags.join(', ')}]` : '';
            const archived = note.archived ? ' (archived)' : '';
            const heading = note.title ? `${note.title}: ` : '';
            return `- ${pin}${note.id}${archived}${tags} ${heading}${note.body.replace(/\s+/g, ' ').slice(0, 140)}`;
        });
        return [`${String(data.total ?? notes.length)} notes (${String(data.archived ?? 0)} archived):`, ...lines].join('\n');
    }
    if (action === 'read') {
        // The whole point of this action: the model gets the note's FULL text, not a
        // 140-character head. Without it an agent asked to expand a note had to ask
        // the user to paste it back, which is exactly the friction this removes.
        const note = data.note;
        if (note === undefined)
            return 'No such note.';
        const meta = [
            `id: ${note.id}`,
            note.title !== '' ? `title: ${note.title}` : '',
            `color: ${note.color}${note.pinned ? ' · pinned' : ''}${note.archived ? ' · archived' : ''}`,
            note.tags.length > 0 ? `tags: ${note.tags.join(', ')}` : '',
            typeof data.path === 'string' ? `file: ${data.path}` : '',
        ].filter((line) => line !== '');
        const linked = Array.isArray(data.links) ? data.links : [];
        const linkedLines = linked.length === 0
            ? []
            : [
                '',
                `Linked notes (${String(linked.length)}):`,
                ...linked.map((entry) => {
                    const other = typeof entry.id === 'string' ? entry.id : '';
                    const label = typeof entry.label === 'string' && entry.label !== '' ? ` — ${entry.label}` : '';
                    const title = typeof entry.title === 'string' && entry.title !== '' ? `"${entry.title}" ` : '';
                    return `- ${title}${other}${label}`;
                }),
            ];
        return [...meta, '', note.body, ...linkedLines].join('\n');
    }
    if (action === 'link' || action === 'unlink') {
        const link = (data.link ?? {});
        const titles = linkTitles(data.notes);
        const from = typeof link.from === 'string' ? endpointText(link.from, titles) : '?';
        const to = typeof link.to === 'string' ? endpointText(link.to, titles) : '?';
        const label = typeof link.label === 'string' && link.label !== '' ? ` — ${link.label}` : '';
        if (action === 'unlink') {
            return data.removed === true ? `Removed the association ${from} ↔ ${to}.` : `No association between ${from} and ${to}.`;
        }
        return `Linked ${from} ↔ ${to}${label}.`;
    }
    if (action === 'links') {
        const links = Array.isArray(data.links) ? data.links : [];
        if (links.length === 0)
            return 'No associations on the wall.';
        const titles = linkTitles(data.notes);
        const head = typeof data.id === 'string'
            ? `Associations of ${endpointText(data.id, titles)} (${String(links.length)}):`
            : `${String(links.length)} association${links.length === 1 ? '' : 's'}:`;
        return [head, ...links.map((link) => {
                const label = typeof link.label === 'string' && link.label !== '' ? ` — ${link.label}` : '';
                return `- ${endpointText(link.from, titles)} ↔ ${endpointText(link.to, titles)}${label}`;
            })].join('\n');
    }
    if (action === 'arrange') {
        const notes = Array.isArray(data.changed) ? data.changed : [];
        const mode = data.grouped === true ? ' into related clusters' : ' into the shelf arrangement';
        return notes.length === 0 ? 'The wall was already tidy.' : `Tidied ${notes.length} note${notes.length === 1 ? '' : 's'}${mode}.`;
    }
    if (action === 'delete' || action === 'clear-archived') {
        const removed = Array.isArray(data.removed) ? data.removed.length : 0;
        return `Removed ${removed} note${removed === 1 ? '' : 's'}.`;
    }
    if (action === 'archive') {
        const notes = Array.isArray(data.notes) ? data.notes : [];
        return notes.length === 0 ? 'No note changed.' : notes.map((note) => `${note.id} ${note.archived ? 'archived' : 'restored'}`).join('\n');
    }
    const note = data.note;
    if (note) {
        const where = note.layout === null ? '' : ` at (${String(note.layout.x)}, ${String(note.layout.y)})`;
        return `${action === 'create' ? 'Created' : 'Updated'} note ${note.id}${note.title ? ` (${note.title})` : ''}${where}: ${note.body.replace(/\s+/g, ' ').slice(0, 140)}`;
    }
    return 'Done.';
}
/** Register the model-facing capture tool when the registry is present. */
function registerAgentTool(ctx, ready) {
    const tools = service(ctx, 'tools');
    if (!tools)
        return;
    ctx.effect(() => {
        const disposer = tools.register({
            name: 'sticky_wall',
            description: "Capture and manage sticky notes on the user's DSH note wall (便签墙): quick inspiration, temporary tasks and short reminders. " +
                'Each note is a real Markdown file under the notes directory: its attributes (title, colour, tags, pin, size, canvas position) live in the YAML frontmatter block at the top, and everything after that block is the note body. ' +
                "Use `read` to get a note's full text, `list` to scan titles, `create`/`update` to write attributes or text, and `move` to place a card on the canvas. " +
                "To revise a note's PROSE you may edit the backing file directly with the file tools — but never modify the frontmatter between the `---` lines; change attributes with this tool's `update` action instead.",
            parameters: {
                type: 'object',
                additionalProperties: false,
                required: ['action'],
                properties: {
                    action: {
                        type: 'string',
                        enum: ['list', 'read', 'create', 'update', 'move', 'archive', 'delete', 'clear-archived', 'arrange', 'link', 'unlink', 'links'],
                        description: 'list: scan notes. read: one note in full plus its links. create/update: write attributes or text. move: place one card on the canvas. archive/delete: batch state changes. clear-archived: permanent sweep. arrange: tidy the whole wall. link/unlink: relate two notes (undirected). links: list associations, whole wall or one note.',
                    },
                    id: { type: 'string', description: 'Exact note id; required by read, update and move. Optional for links: list one note\'s associations.' },
                    from: { type: 'string', description: 'Association endpoint; required by link and unlink.' },
                    to: { type: 'string', description: 'Association endpoint; required by link and unlink.' },
                    label: { type: 'string', description: `Optional association label (max ${LIMITS.linkLabel} characters); used by link.` },
                    ids: { type: 'array', items: { type: 'string' }, description: `Note ids; required by archive and delete (1–${LIMITS.bulk} entries).` },
                    body: { type: 'string', description: `The note text. Required by create; optional patch field for update. Max ${LIMITS.body} characters.` },
                    title: { type: 'string', description: `Short heading (max ${LIMITS.title} characters); '' clears it.` },
                    tags: { type: 'array', items: { type: 'string' }, description: `Lowercase tags (max ${LIMITS.tags}, each max ${LIMITS.tag} characters); [] clears them.` },
                    color: { type: 'string', enum: ['yellow', 'pink', 'green', 'blue', 'purple', 'orange'], description: 'Pastel note colour.' },
                    pinned: { type: 'boolean', description: 'Pin the note to the top of the wall.' },
                    archived: {
                        type: 'boolean',
                        // Required rather than defaulted: a model asked to RESTORE a note that
                        // merely omits this field used to re-archive it, silently doing the
                        // opposite of the request. A destructive flag must never default.
                        description: 'Required by archive: true archives, false restores. Never omitted.',
                    },
                    includeArchived: { type: 'boolean', description: 'list only: include archived notes (default false).' },
                    x: { type: 'number', description: 'Canvas horizontal position of the card, in canvas pixels. Used by create and move.' },
                    y: { type: 'number', description: 'Canvas vertical position of the card, in canvas pixels. Used by create and move.' },
                    width: { type: 'string', enum: ['sm', 'md', 'lg'], description: 'Card width preset. Used by create and move.' },
                    rotate: { type: 'number', description: 'Card tilt in degrees, clamped to ±12. Used by create and move.' },
                    limit: { type: 'integer', description: `list only: how many notes to return (1–${LIMITS.listLimit}, default 20).` },
                    links: { type: 'array', items: { type: 'string' }, description: 'create only: existing note ids to relate the new note to. The first one anchors the placement; the note is not created if any id is unknown.' },
                    group: { type: 'boolean', description: 'arrange only: cluster related notes together instead of ordering purely by card size.' },
                },
            },
            timeoutMs: 20_000,
            isConcurrencySafe(args) {
                if (typeof args !== 'object' || args === null)
                    return false;
                const action = args.action;
                return action === 'list' || action === 'read' || action === 'links';
            },
            output: {
                schema: { type: 'object', additionalProperties: true },
                render(_args, value) {
                    return [{ type: 'text', text: renderWall(value) }];
                },
            },
            async execute(raw, execution) {
                execution.signal.throwIfAborted();
                const store = await ready;
                const args = (raw ?? {});
                /** A complete placement from the flat coordinates, when all of them exist. */
                const layoutFrom = () => {
                    if (typeof args.x !== 'number' || typeof args.y !== 'number')
                        return undefined;
                    const width = args.width === 'sm' || args.width === 'md' || args.width === 'lg' ? args.width : 'md';
                    return { x: args.x, y: args.y, rotate: typeof args.rotate === 'number' ? args.rotate : 0, width };
                };
                /**
                 * Titles for the endpoints of one association action.
                 *
                 * The ids are the machine identity; a title is what makes the rendered
                 * result readable in a transcript. Both endpoints are read from disk at
                 * call time, so a title edited by hand is picked up here too.
                 */
                const noteTitles = async (ids) => {
                    const unique = [...new Set(ids)];
                    const entries = await Promise.all(unique.map(async (id) => ({ id, title: (await store.read(id))?.title ?? '' })));
                    return entries.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
                };
                /** Titles for every endpoint in a graph, in one directory read. */
                const graphTitles = async (links) => {
                    const all = await store.list(true, 'pinned');
                    const byId = new Map(all.map((note) => [note.id, note.title]));
                    const ids = [...new Set(links.flatMap((link) => [link.from, link.to]))].sort();
                    return ids.map((id) => ({ id, title: byId.get(id) ?? '' }));
                };
                switch (args.action) {
                    case 'list': {
                        // `includeArchived` was declared but ignored: `summary()` always read
                        // every note, so the tool's own description was false. Filter here so
                        // the flag means what it says.
                        const summary = await store.summary(typeof args.limit === 'number' ? args.limit : 20);
                        const notes = args.includeArchived === true ? summary.notes : summary.notes.filter((note) => !note.archived);
                        return { action: 'list', ...summary, notes, archived: summary.archived, total: summary.total };
                    }
                    case 'read': {
                        const id = String(args.id ?? '');
                        const note = await store.read(id);
                        if (note === null)
                            throw new Error(`No note with id ${JSON.stringify(id)}.`);
                        const links = await store.linksOf(id);
                        const neighbours = await store.neighboursOf(id);
                        const titles = new Map(neighbours.map((neighbour) => [neighbour.id, neighbour.title]));
                        // v1 is undirected, so the neighbour is "the other end"; the label
                        // is the only per-edge datum the model can act on today.
                        const linked = links.map((link) => {
                            const other = link.from === id ? link.to : link.from;
                            const entry = { id: other, title: titles.get(other) ?? '' };
                            if (link.label !== undefined)
                                entry.label = link.label;
                            return entry;
                        }).sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
                        return { action: 'read', note, path: store.pathOf(id), links: linked };
                    }
                    case 'create': {
                        const placement = layoutFrom();
                        const links = Array.isArray(args.links) ? args.links.map(String) : undefined;
                        return {
                            action: 'create',
                            note: await store.create({
                                body: String(args.body ?? ''),
                                ...(typeof args.title === 'string' ? { title: args.title } : {}),
                                ...(Array.isArray(args.tags) ? { tags: args.tags.map(String) } : {}),
                                ...(typeof args.color === 'string' ? { color: args.color } : {}),
                                ...(typeof args.pinned === 'boolean' ? { pinned: args.pinned } : {}),
                                ...(placement === undefined ? {} : { layout: placement }),
                            }, undefined, links === undefined ? {} : { links }),
                        };
                    }
                    case 'update':
                        return {
                            action: 'update',
                            note: await store.update(String(args.id ?? ''), {
                                ...(typeof args.body === 'string' ? { body: args.body } : {}),
                                ...(typeof args.title === 'string' ? { title: args.title } : {}),
                                ...(Array.isArray(args.tags) ? { tags: args.tags.map(String) } : {}),
                                ...(typeof args.color === 'string' ? { color: args.color } : {}),
                                ...(typeof args.pinned === 'boolean' ? { pinned: args.pinned } : {}),
                                ...(typeof args.archived === 'boolean' ? { archived: args.archived } : {}),
                            }),
                        };
                    case 'link': {
                        const from = String(args.from ?? '');
                        const to = String(args.to ?? '');
                        const label = typeof args.label === 'string' ? args.label : undefined;
                        const link = await store.link(from, to, label);
                        return { action: 'link', link, notes: await noteTitles([link.from, link.to]) };
                    }
                    case 'unlink': {
                        const from = String(args.from ?? '');
                        const to = String(args.to ?? '');
                        const removed = await store.unlink(from, to);
                        return {
                            action: 'unlink',
                            removed,
                            link: { from, to },
                            notes: await noteTitles([from, to]),
                        };
                    }
                    case 'links': {
                        const id = typeof args.id === 'string' && args.id !== '' ? args.id : undefined;
                        const links = await store.linksOf(id);
                        return { action: 'links', links, notes: await graphTitles(links), ...(id === undefined ? {} : { id }) };
                    }
                    case 'move': {
                        const id = String(args.id ?? '');
                        const current = await store.read(id);
                        if (current === null)
                            throw new Error(`No note with id ${JSON.stringify(id)}.`);
                        // A move keeps whatever the caller did not restate, so positioning a
                        // card does not silently change its size or straighten its tilt.
                        const base = current.layout;
                        const layout = {
                            x: typeof args.x === 'number' ? args.x : base?.x ?? 0,
                            y: typeof args.y === 'number' ? args.y : base?.y ?? 0,
                            rotate: typeof args.rotate === 'number' ? args.rotate : base?.rotate ?? 0,
                            width: args.width === 'sm' || args.width === 'md' || args.width === 'lg' ? args.width : base?.width ?? 'md',
                        };
                        return { action: 'move', note: await store.move(id, layout) };
                    }
                    case 'archive':
                        // A destructive flag must be stated, never inferred.
                        if (typeof args.archived !== 'boolean')
                            throw new Error('archive requires `archived: true` to archive or `archived: false` to restore.');
                        return { action: 'archive', notes: await store.setArchived(args.ids ?? [], args.archived) };
                    case 'delete':
                        return { action: 'delete', removed: await store.remove(args.ids ?? []) };
                    case 'clear-archived':
                        return { action: 'clear-archived', removed: await store.clearArchived() };
                    case 'arrange': {
                        const grouped = args.group === true;
                        return { action: 'arrange', grouped, changed: await store.arrange({ group: grouped }) };
                    }
                    default:
                        throw new Error(`Unknown sticky_wall action ${JSON.stringify(args.action)}.`);
                }
            },
        });
        return disposer;
    }, 'skillre-sticky-wall agent tool');
}
/**
 * Enrol every live agent Session in writing the notes directory.
 *
 * Reads of a note are never sandboxed, but the wall hands the model each note's
 * real `.md` path, so revising prose through the file tools is a normal thing to
 * do. Under `workspace-write` a Session started in another working directory may
 * not write outside its own directory, and the only way through is a per-edit
 * escalation the user has to confirm. The Host's shared sandbox policy is the
 * supported place to pre-authorise one directory instead, so this plugin adds the
 * notes directory to the Sessions it can see and keeps everything else confined.
 *
 * Both services are read optionally. A profile that fences nothing (`fs-local`)
 * mounts no `sandboxPolicy`, and a DSH older than the registration API exposes a
 * policy service without it; in either case the wall keeps working and a direct
 * edit stays confined exactly as it was before this feature existed.
 */
function installNotesWriteGrant(ctx, notesDir, ready) {
    grantNotesDirectory({
        directory: notesDir,
        directoryReady: ready,
        policy: service(ctx, 'sandboxPolicy'),
        listLiveAgents: () => service(ctx, 'agents')?.list() ?? [],
        // `ctx.on` is typed from the Host's event map, which this plugin cannot see;
        // the runtime surface is the string-keyed one Cordis itself exposes.
        events: ctx,
        effect: (callback, label) => ctx.effect(callback, label),
        log: (message) => ctx.logger?.warn?.(`sticky-wall: ${message}`),
    });
}
export function apply(ctx, rawConfig = {}) {
    const config = resolveConfig(rawConfig);
    const connection = service(ctx, 'connection');
    if (!connection?.fetch?.register)
        throw new Error('Sticky wall requires the current DSH Connection exact Fetch-route registry.');
    const notesDir = resolveNotesDir(config.notesDir, process.env, homedir());
    // The legacy storage domain is now OPTIONAL: notes live on disk, and the
    // domain is only opened once, to drain a 0.7.x install's records into `.md`
    // files. A profile that never had the domain simply has nothing to migrate.
    const facility = service(ctx, 'storageDomain');
    const ready = StickyWallStore.open({
        notesDir,
        maxNotes: config.maxNotes,
        seedWelcomeNote: config.seedWelcomeNote,
        readLegacy: facility?.open === undefined ? undefined : () => readLegacyNotes(facility),
        // Where a broken 0.8.0 run quarantined the legacy records, so the corrected
        // migration can recover them from `.bak` files instead of reporting an
        // already-migrated wall and leaving the user's notes stranded.
        legacyNotesDir: facility?.open === undefined ? undefined : legacyNotesDirOf(notesDir),
        log: (message) => ctx.logger?.warn?.(`sticky-wall: ${message}`),
    });
    ready.catch((error) => {
        // The route and the tool both await `ready`, so the failure also reaches the
        // first caller; log it once so it is never silent in the Host log.
        ctx.logger?.error?.(`sticky-wall: notes directory failed to open: ${error instanceof Error ? error.message : String(error)}`);
    });
    ctx.effect(() => () => {
        void ready.then((store) => store.close()).catch(() => { });
    }, 'skillre-sticky-wall storage lifetime');
    installNotesWriteGrant(ctx, notesDir, ready);
    ctx.effect(() => connection.fetch.register(createExecuteRoute(async () => {
        const store = await ready;
        return {
            snapshot: (includeArchived, sort) => store.snapshot(includeArchived, sort),
            revisionOf: () => store.revision(),
            notesDir: store.notesDir,
            create: (input, id, options) => store.create(input, id, options),
            update: (id, patch) => store.update(id, patch),
            link: (from, to, label) => store.link(from, to, label),
            unlink: (from, to) => store.unlink(from, to),
            setArchived: (ids, archived) => store.setArchived(ids, archived),
            remove: (ids) => store.remove(ids),
            clearArchived: () => store.clearArchived(),
            move: (id, layout) => store.move(id, layout),
            arrange: (options) => store.arrange(options),
        };
    })), 'skillre-sticky-wall client route');
    if (config.enableAgentTool)
        registerAgentTool(ctx, ready);
}
