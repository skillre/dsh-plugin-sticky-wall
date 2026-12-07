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
import { type StoreSnapshot } from './store.js';
import { type CentreReserve, type Link, type Note, type NoteInput, type NoteLayout, type NotePatch, type NoteSort, type WallResult } from './types.js';
/** Path of the exact route, under the shared `/api` channel. */
export declare const EXECUTE_PATH = "/api/skillre-sticky-wall/execute";
/** One buffered exact Fetch route as the Connection registry accepts it. */
export interface FetchRoute {
    readonly path: string;
    readonly methods: readonly ['POST'];
    readonly requestBody: 'buffered';
    readonly fetch: (request: Request) => Promise<Response>;
}
/** The Host Connection face this plugin depends on. */
export interface HostConnection {
    readonly fetch: {
        register(route: FetchRoute): () => Promise<void>;
    };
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
    snapshot(includeArchived?: boolean, sort?: NoteSort): Promise<StoreSnapshot>;
    /**
     * The Host's directory fingerprint, for the Client's cheap poll.
     *
     * Async because it stats the real directory: an edit made outside the store
     * (by an editor, a file tool or another window) must change this number.
     */
    revisionOf(): Promise<number>;
    /** Absolute directory the notes live in. */
    readonly notesDir: string;
    create(input: NoteInput, id?: string, options?: {
        centreReserve?: CentreReserve | undefined;
        links?: string[] | undefined;
    }): Promise<Note>;
    update(id: string, patch: NotePatch): Promise<Note>;
    /**
     * Create (or relabel) one undirected association.
     *
     * The pair is unique whichever way round it is written; the store returns the
     * edge as it now exists, so a Client can reconcile without a second read.
     */
    link(from: string, to: string, label?: string): Promise<Link>;
    /** Remove one undirected association; `false` when it was not there. */
    unlink(from: string, to: string): Promise<boolean>;
    setArchived(ids: string[], archived: boolean): Promise<Note[]>;
    remove(ids: string[]): Promise<string[]>;
    clearArchived(): Promise<string[]>;
    move(id: string, layout: NoteLayout): Promise<Note>;
    arrange(options?: {
        centreReserve?: CentreReserve | undefined;
        group?: boolean | undefined;
    }): Promise<Note[]>;
}
/**
 * Build the exact route Connection registers; every failure stays inside the
 * envelope. `ready` resolves the store lazily so a storage-open failure is
 * reported on the first request instead of at registration time.
 */
export declare function createExecuteRoute(ready: () => Promise<WallActions>): FetchRoute;
/** Re-export the result envelope type for the Client half's structural mirror. */
export type { WallResult };
