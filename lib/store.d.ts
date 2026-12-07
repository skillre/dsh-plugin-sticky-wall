/**
 * Durable note store over the real `.md` files under the notes directory.
 *
 * The Host owns all data: the Client renders snapshots and submits intents, and
 * every write goes through {@link StickyWallStore} — validate, persist, then
 * hand back the changed records.
 *
 * 0.8.0 moved the notes off the storage domain and onto plain files the user can
 * open in any editor: one `.md` per note, frontmatter for the attributes, the
 * body being the note text itself. That shape is why this store looks the way it
 * does:
 *
 * - **The directory is the only source of truth.** There is no note cache: every
 *   read — the wall snapshot, one note, the counts, the poll — goes to the files
 *   on disk. A note edited in an external editor, by another tool, or by a second
 *   DSH window is therefore visible on the very next read. The previous build
 *   loaded the directory once at `open()` and served an authoritative in-memory
 *   copy, so a file changed behind its back stayed invisible until a restart —
 *   the bug that made a hand-edited title appear to be lost.
 * - **Reads are transient.** A read parses the files it needs and retains
 *   nothing: a wall of hundreds of notes no longer pins every body in the Host
 *   process for the plugin's lifetime. The poll (`revision`) only stats the
 *   directory — it never reads a body.
 * - **Writes go to disk atomically.** A mutation reads the note it is about to
 *   change from disk first, so it applies OVER an external edit instead of
 *   rewriting a stale copy. The bytes then go to a sibling temp file that is
 *   `rename`d over the target: within one directory that is atomic, so a reader —
 *   or a crash — sees either the old note or the new one, never a half-written
 *   file.
 * - **Every mutation is serialised** on one chain, so a check-then-write pair —
 *   the `maxNotes` count followed by the write — cannot interleave with another
 *   request. This does not make cross-PROCESS writes safe: two DSH instances on
 *   one directory are still last-writer-wins per note (see README).
 * - **One unreadable file never takes the wall down.** A file that is too large,
 *   misnamed or carries a broken frontmatter block is skipped, or degraded to a
 *   note with `metaError`, but never thrown away.
 *
 * The revision is consequently a FINGERPRINT of the directory — each note file's
 * name, size and timestamps, plus the association file's — not a write counter. It changes when a file is
 * written, edited, renamed or removed, whether through this store or not; the
 * Client only needs to know "is this the same wall I already have?".
 */
import { type LinksFileError } from './links.js';
import { type CentreReserve, type Link, type Note, type NoteInput, type NoteLayout, type NotePatch, type NoteSort, type WallCounts } from './types.js';
/** Failure carrying a stable code the transport maps onto the RPC envelope. */
export declare class WallError extends Error {
    readonly code: string;
    readonly details: Record<string, unknown>;
    constructor(code: string, message: string, details?: Record<string, unknown>);
}
/**
 * The legacy storage-domain table face, kept only so the one-time migration can
 * read what a 0.7.x install left behind.
 *
 * The store itself no longer touches a domain: the caller opens the legacy
 * domain, drains its `notes` table into `Note[]`, and hands that array to
 * `open()` as `readLegacy`. Mirroring the two-method shape here means the Host
 * entry does not have to re-declare it, and keeps the old file's public surface
 * importable while the migration exists.
 */
export interface DomainTable {
    get(key: string): unknown;
    entries(): Iterable<[string, unknown]>;
    keys(): Iterable<string>;
    readonly size: number;
    put(key: string, value: Note): Promise<void>;
    update(key: string, transform: (value: Note) => Note): Promise<Note>;
    delete(key: string): Promise<boolean>;
}
/** The opened-domain handle a legacy migration reads through. */
export interface DomainHandle {
    table(name: string): DomainTable;
    close(): Promise<void>;
}
/** Everything `open()` needs to build a store. */
export interface StoreOptions {
    /** Directory holding one `.md` per note; created recursively when absent. */
    notesDir: string;
    /** Reject a write that would take the live (non-archived) note count past this. */
    maxNotes: number;
    /** Write the built-in welcome note when the wall is empty. */
    seedWelcomeNote: boolean;
    /**
     * Reader for the legacy storage-domain notes.
     *
     * When present, `open()` runs the one-time migration BEFORE scanning the
     * directory. Leave it out and the store opens whatever `.md` files are there
     * and nothing else — which is what the tests and any non-DSH caller want.
     */
    readLegacy?: (() => Promise<Note[]>) | undefined;
    /**
     * Where a broken 0.8.0 run quarantined the legacy records.
     *
     * Passed through to the migration so it can recover a wall that build left
     * looking empty. Omit it when the caller has no legacy medium at all.
     */
    legacyNotesDir?: string | undefined;
    /** Injectable clock; tests use a stepping clock so timestamps are distinct. */
    now?: (() => Date) | undefined;
    /** Sink for non-fatal problems (an oversized or unreadable note file). */
    log?: ((message: string) => void) | undefined;
}
/**
 * Why the wall's association file could not be read completely.
 *
 * `malformed` / `newer-version` come from the format module; the rest are
 * storage-level problems the parser never sees. The Client only needs a stable
 * token (it shows a generic "relations could not be read" notice), and the Host
 * log carries the detail. A missing file is NOT a problem: an empty graph.
 */
export type LinksProblem = LinksFileError | 'oversized' | 'unreadable' | 'too-many';
/**
 * The projection a read returns: the notes the caller asked for, the whole-wall
 * counts, and the directory fingerprint they were read at.
 *
 * `counts` is computed over EVERY note, not over `notes`: the default snapshot
 * omits archived notes, so a count derived from the returned array would always
 * report zero archived. `links` is the wall's whole association graph, pruned to
 * the notes that still exist, and `linksError` is present only when the file
 * could not be read completely.
 */
export interface StoreSnapshot {
    notes: Note[];
    counts: WallCounts;
    /** The wall's association graph; archived endpoints are kept. */
    links: Link[];
    /** Why the links file was incomplete, when it was. */
    linksError?: LinksProblem | undefined;
    revision: number;
}
/** The store facade the Host endpoint and the agent tool share. */
export declare class StickyWallStore {
    /** Absolute directory the notes live in. */
    readonly notesDir: string;
    private readonly maxNotes;
    private readonly now;
    private readonly log;
    private closed;
    /** File problems already logged, so a per-request read does not spam the log. */
    private readonly reported;
    /**
     * Store-level mutation chain.
     *
     * A read-then-write pair (the `maxNotes` check followed by the file write) is
     * two steps, and two concurrent creates at the boundary would both read the
     * pre-write state and both succeed. Every mutation therefore runs on this
     * chain, so each check and its write are one indivisible step.
     *
     * Reads are NOT on the chain: they only observe, and an atomic write means a
     * reader sees either the old file or the new one.
     */
    private chain;
    private constructor();
    /**
     * Open the notes directory.
     *
     * Order matters: the one-time migration runs BEFORE the directory is created,
     * because the migration publishes its result with a single atomic `rename` of
     * a staging directory and would otherwise have to rename over a directory this
     * method had just made. Opening loads nothing: the wall is read from disk per
     * request, and the only directory work this method does is decide whether the
     * wall is brand new and needs its welcome note.
     */
    static open(options: StoreOptions): Promise<StickyWallStore>;
    /**
     * The directory fingerprint: equal means no note file changed since it was
     * taken.
     *
     * This is the cheap poll behind the Client's background refresh. It stats the
     * directory and nothing else — no body is read — so a wall nobody touched costs
     * one listing, and an edit made OUTSIDE this store (an editor, the agent's file
     * tools, a second window) changes the number and triggers a reload. That is
     * exactly what the old write-counter revision could never do.
     */
    revision(): Promise<number>;
    /**
     * Close the store: drain queued writes, then refuse new ones.
     *
     * Draining is the point. A mutation that started before `close()` may still be
     * writing its file; dropping the chain would acknowledge a note to the Client
     * and then lose it on shutdown.
     */
    close(): Promise<void>;
    private assertOpen;
    /** Queue one mutation so its checks and writes cannot interleave with another. */
    private mutate;
    /** Absolute `.md` path for a note id. */
    pathOf(id: string): string;
    /** Absolute path of the wall's association file. */
    private linksPath;
    /**
     * Stat `links.json` into the same shape a note scan produces, or `null` when
     * the wall has no association file.
     *
     * A directory or symlink at that name is not the file: only a regular file is
     * read, exactly like the note scan. A vanished file is the normal "empty
     * graph" answer; any other stat error is logged once and treated as absent so
     * a permission problem cannot take the whole wall down.
     */
    private statLinksFile;
    /**
     * Read the association file, never throwing for bad content.
     *
     * The returned `file` is the exact stat the caller should fold into the
     * fingerprint, so a snapshot's graph and its revision come from the same
     * observation. Parse problems keep whatever entries were usable and return a
     * stable problem token; the file itself is never rewritten here.
     */
    private loadLinksFile;
    /**
     * Persist associations atomically: sibling temp file, then rename over the
     * target. `serializeLinksFile` normalises and sorts, so a write cannot persist
     * a duplicate or a self-link.
     */
    private writeLinksFile;
    /**
     * The links a read may hand out: pruned to existing note files, then capped.
     *
     * Pruning against the directory listing (archived notes included) drops edges
     * to notes that were deleted outside this store. The cap is a client-rendering
     * guard: a file inside the byte limit can still hold far more edges than the
     * documented wall maximum, and showing all of them would defeat the 2000-edge
     * promise. Truncation is reported, never silent.
     */
    private snapshotLinks;
    /**
     * Refuse to rewrite a links file this build does not fully understand.
     *
     * Reads are fail-soft, writes are not: rewriting a newer schema, a file whose
     * JSON is broken or one too large to read would silently destroy relations the
     * user can still see. The error tells them what to fix; the file itself is left
     * exactly as it is.
     */
    private assertLinksWritable;
    /**
     * Report a file problem once per distinct key.
     *
     * Reads happen per request now, so logging every skip would repeat the same
     * line on every poll. The key is the file name plus what failed, so a genuinely
     * new problem is still reported.
     */
    private report;
    /**
     * Stat the notes directory into the files a read might use.
     *
     * Deliberately forgiving, because the directory is the user's: a subdirectory,
     * a file that is not named after a valid note id, or one that vanishes or
     * cannot be stat'ed is skipped and the rest of the wall still reads. No file
     * content is read here — this is the poll path as well as the first step of a
     * full read.
     */
    private scan;
    /**
     * Read and parse one scanned note file; `null` when it cannot be a note.
     *
     * The size cap is checked BEFORE the read: the point of it is not to hand a
     * 200 MB accidental paste to the parser at all.
     */
    private readScan;
    /** Read every scanned file, dropping the ones that cannot be notes. */
    private readAll;
    /**
     * Read one note by id straight from its file.
     *
     * A missing file (or an id that cannot be a file name) is `null`, not an
     * error: the caller decides whether that is a `not-found` or a harmless
     * "absent". This is also why the id is re-validated here — the agent tool and
     * the RPC both pass user text through.
     */
    private readById;
    /**
     * Persist one note.
     *
     * The bytes go to a sibling temp file and are then `rename`d over the target:
     * within one directory that is atomic, so a reader — or a crash — sees either
     * the old note or the new one and never a half-written file. Writing the
     * target directly would truncate it first, and a crash in that window loses
     * the note outright.
     */
    private writeNote;
    /** Remove one note file; already gone is not an error. */
    private dropFile;
    /**
     * Reject a write that would take the live (non-archived) note count past
     * `maxNotes`.
     *
     * Every path that can make a note live goes through this — `create`, an
     * `update` that unarchives, and a batch restore — because the documented cap
     * is an invariant of the wall, not a hint on the create form. The caller
     * passes the notes it just read, so the check costs no extra disk read.
     */
    private assertRoom;
    /**
     * Write the one-time welcome note on a brand-new wall.
     *
     * Emptiness is judged by the directory listing, not by parsing every note: the
     * seed must never write into a directory that already holds note files, even
     * ones this build cannot parse — that is how the 0.8.0 incident overwrote a
     * user's recovered wall.
     */
    private seedWelcomeNote;
    /**
     * One note by id, or `null` when the wall has no such note.
     *
     * Read from disk on every call: a note edited outside the store is returned as
     * it is now, not as it was when the plugin started.
     */
    read(id: string): Promise<Note | null>;
    /**
     * The association graph, optionally restricted to one note's edges.
     *
     * One graph for the whole wall or the incident edges of one note; the same
     * pruning and cap as `snapshot()` apply, so the agent tool can never see more
     * edges than the Client would render. Malformed content is logged by the
     * loader and the usable part is returned; a read never throws for bad links.
     */
    linksOf(id?: string): Promise<Link[]>;
    /**
     * The notes on the other end of one note's associations.
     *
     * Sorted by id so two reads of an unchanged graph produce the same list; the
     * neighbour's own file is the source of its title, so an agent sees the note as
     * it is on disk right now rather than a cached summary.
     */
    neighboursOf(id: string): Promise<Note[]>;
    /**
     * Read the wall and the two numbers the Client needs in one pass.
     *
     * One directory scan, one parse of each note, one fingerprint: the transport's
     * `list` must return notes AND whole-wall counts AND the revision they were
     * read at, and doing that as three separate store calls would read every file
     * three times.
     */
    snapshot(includeArchived?: boolean, sort?: NoteSort): Promise<StoreSnapshot>;
    /** Every stored note, newest-relevant first; archived ones only on request. */
    list(includeArchived?: boolean, sort?: NoteSort): Promise<Note[]>;
    /**
     * The wall's real composition: how many notes exist, live and archived.
     *
     * This is the ONLY honest source for those numbers. `list` returns a
     * projection — the default call omits archived notes entirely — so a caller
     * counting `archived` out of a `list` result is counting its own filter and
     * will read zero on a wall that has an archive. Every note on disk is counted
     * here, archived or not.
     */
    counts(): Promise<WallCounts>;
    /**
     * Create one note from a Client or agent submission.
     *
     * `options.centreReserve` is the Client's zoom-corrected version of the clear
     * rectangle around the wall's centrepiece. It only affects a note created
     * WITHOUT a layout: the Host places that note in the nearest free gap, which
     * is what makes a capture from the centre field appear right next to the field
     * instead of wherever an index-derived spiral happened to reach.
     */
    create(input: NoteInput, id?: string, options?: {
        centreReserve?: CentreReserve | undefined;
        links?: string[] | undefined;
    }): Promise<Note>;
    private createNow;
    /** Apply one patch; `updatedAt` moves only when a field actually changed. */
    update(id: string, patch: NotePatch): Promise<Note>;
    private updateNow;
    /**
     * Create one undirected association, or update the label of an existing one.
     *
     * Links are wall-level data, so this never writes a `.md` file and never bumps
     * a note's `updatedAt`: relating two notes is not editing either note. The pair
     * is idempotent — asking twice returns the existing edge — and a label change
     * is the only thing that produces a second write.
     *
     * Endpoints must be note files that exist (archived notes included): a relation
     * to an id the wall cannot show would be invisible dead weight. A broken or
     * newer links file is refused rather than overwritten (see
     * {@link assertLinksWritable}).
     */
    link(from: string, to: string, label?: string): Promise<Link>;
    private linkNow;
    /**
     * Remove one undirected association; `false` when it was not there.
     *
     * Idempotent by design: a UI that loses a race with another window should be
     * able to retry "disconnect these two" without a spurious error. A broken or
     * newer links file is still refused, because the write would otherwise drop
     * data the read could not see.
     */
    unlink(from: string, to: string): Promise<boolean>;
    private unlinkNow;
    /**
     * Drop every association touching a note that was just deleted.
     *
     * Called AFTER the note files are gone and never allowed to fail the delete: a
     * user who removed a note must not be told the removal failed because the
     * association file was read-only. A leftover edge is harmless — every read
     * prunes against the directory — and the next association write drops it.
     */
    private pruneLinksAfterRemoval;
    /**
     * Flip the archived flag on a batch; returns the notes that actually moved.
     *
     * Every id is resolved BEFORE the first write: a missing id rejects the whole
     * request, so a bad batch cannot leave half the selection archived while the
     * Client still believes the mutation failed.
     */
    setArchived(ids: string[], archived: boolean): Promise<Note[]>;
    private setArchivedNow;
    /**
     * Delete a batch; returns the ids that were removed.
     *
     * The whole selection is resolved before the first delete, so a request
     * naming an absent note changes nothing: a caller is never told the batch
     * failed while part of it was already applied. Batch semantics match
     * {@link setArchived}.
     */
    remove(ids: string[]): Promise<string[]>;
    private removeNow;
    /**
     * Move one card on the free canvas.
     *
     * Moving is its own operation rather than an `update` patch: it deliberately
     * does NOT bump `updatedAt`, because rearranging a wall is not editing a
     * note's content and must not reshuffle a "by updated" sort. The write is
     * still serialised on the mutation chain so two drags cannot race.
     */
    move(id: string, layout: NoteLayout): Promise<Note>;
    private moveNow;
    /**
     * Tidy the wall: repack every note into a deterministic shelf arrangement.
     *
     * Returns only the notes that actually moved, so the Client can reconcile
     * without refetching the whole wall, and pressing tidy on an already-tidy
     * wall is a no-op instead of a write storm.
     */
    arrange(options?: {
        centreReserve?: CentreReserve | undefined;
        group?: boolean | undefined;
    }): Promise<Note[]>;
    private arrangeNow;
    /**
     * Permanently remove every archived note.
     *
     * The archived set is read once and deleted in order; a delete failure stops
     * the sweep and surfaces, leaving the remaining archived notes intact rather
     * than reporting a clean sweep that did not happen.
     */
    clearArchived(): Promise<string[]>;
    private clearArchivedNow;
    /** Compact plain-text digest of the wall for the model-facing tool. */
    summary(limit?: number): Promise<{
        total: number;
        archived: number;
        notes: Note[];
    }>;
}
