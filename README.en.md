# @skillre/dsh-plugin-sticky-wall · Sticky Wall

> Status: experimental · for DSH `0.4.0-alpha.1`

A sticky-note wall in the DSH left sidebar: capture a passing idea, a piece of temporary work, or a short reminder, and place it on the board **like a real sticky on a desk** — drag it, resize it, tidy the whole wall in one click, and **draw a line between related notes**. Bodies are written in **Markdown** and rendered right on the card. The Host persists both the notes and their placement, and **every note is a real Markdown file**: position and content survive a DSH restart, and you can open, search or back them up in any editor with DSH closed.

[中文](README.md)

## What it solves

Ideas arrive at the busiest moments, and the friction of "open a document, invent a title, pick a folder" is enough to lose them. The sticky wall compresses it into three steps: click the sidebar entry, type one line, press `⌘/Ctrl + Enter`. It is a **scratchpad**, not a knowledge base: no hierarchy, automatic backlinks or rich text — just capture now and find it later. Notes can be related by hand, but that is a visual mark on the canvas, not a backlink system.

Non-goals: task management (no scheduling, assignment or reminders), collaboration, exporting a Markdown knowledge base, or a WYSIWYG rich-text editor (the body stays Markdown source; rendering is a reading view).

## Features

- **Sidebar entry** — a "Notes" glyph in `sidebar.panellist`; clicking it swaps the centre column to the wall.
- **Free canvas** — notes are cards on a canvas, not list rows. Position, rotation and a three-step width (small/medium/large) are note data owned by the Host, so the same wall opens with the same arrangement in another window.
- **Drag to place** — press anywhere on a card and drag; the drop lands on the new position immediately and then writes it to the Host, so the card never snaps back first. A drag does **not** bump `updatedAt`, so tidying your desk never reshuffles a "by updated" sort.
- **A wall with a middle** — "Tidy" packs every note into a **compact composition hugging a clear rectangle** at the world origin, which is kept free for the greeting and the quick-capture field; the camera opens with the whole wall framed and centred. The packer follows the rectangle's own **contour** rather than a circle, so every card is only half its own size away from the middle: the same fourteen notes occupy 1261x705 instead of 1645x1794, and frame at **84% instead of 36%**. Each candidate slot is scored by the zoom the whole wall would need, so the result is a wide, low cluster rather than a disc that leaves the window's sides empty. The reserve is measured against each card's **edge**. Tidy keeps it constant in world space; a **single new note** instead follows where the field really is in world space, so capturing after panning or zooming still lands beside the field rather than behind it.
- **The centre is the entry point** — the middle of the wall is an always-available capture field: type a line, press Enter, and it becomes a note without opening the form. The new note lands in the **nearest free gap to the field** rather than being thrown off screen — or hidden behind it.
- **The arrival is visible** — a new card pops in and holds a ring for about 0.9s; if the gap is not on screen the camera brings it to the free space **beside the capture field** (whichever of above/below/left/right needs the least movement), zooming out only when nothing fits, so a capture never leaves you guessing whether it worked. It deliberately does **not** centre the card, because the centre of the viewport is where the field is drawn.
- **The reserve is a magnetic edge** — dragging a card onto the capture field pushes it to the nearest clear spot instead of letting it cover the input.
- **One-click tidy** — "Tidy" repacks deterministically and collision-checks every card against the ones already placed, so the same wall always yields the same arrangement and cards never overlap.
- **Tidy by links** — the dock's `⋯` menu offers a grouped tidy: connected notes are packed as clusters before the usual compact packing, shortening the average edge by 31–42% in measurements; the default tidy's algorithm and result are byte-for-byte unchanged.
- **Three views** — canvas (default, free placement), grid (responsive masonry for reading long notes) and list (one line per note for finding one by title).
- **Associations** — drag from a card's edge handle onto another note to create an **undirected relation** (`Shift` + drag a card does the same; clicking the handle opens a searchable "Link a note" picker). The dock's **Link mode** makes the whole card a connector: arm it, then drag from any note onto another to connect them, repeatedly; press `Esc` or the hint's **Exit** to leave the mode. Relations are drawn as curves on the canvas. Clicking a card highlights its **one-hop neighbours** and the related edges while the rest fades; clicking blank paper or pressing `Esc` clears it. Clicking an edge selects it, the dock offers **Disconnect**, and `Delete` / `Backspace` also removes it. Relations live in `links.json` beside the notes — wall-level data, never written into a note's body or frontmatter. Cards and list rows show the link count; the note sheet has a **Linked notes** block (click a neighbour to open it, `×` disconnects, `+ Link…` opens the picker); pressing `L` on a focused card opens the picker too; edges can be focused with `Tab`, selected with `Enter` and removed with `Delete`.
- **Full-window canvas** — the wall fills the entire window: no title row and no toolbar row. Every control lives in one **floating dock** at the bottom.
- **A compact dock** — only the frequent actions stay in the strip: search, filters, three **icon** view buttons, zoom (`− / percent / +`, where the percentage is itself the reset button), tidy and new. Sort, show-archived and clear-archive moved into a `⋯` overflow menu. The dock is a **single row**, centred, and sizes to the window, so no button spills past the strip it is drawn on.
- **Camera** — drag empty paper to pan, scroll to pan, `⌘/Ctrl + wheel` to zoom around the pointer (0.35×–2×). Opening the wall and pressing reset both frame the whole wall and centre it. The greeting and the capture field are **page chrome**: they keep their natural size at every zoom level instead of shrinking with the canvas.
- **The centre tally** — the "N notes · M archived" line under the greeting describes the **whole wall**, not the current filter, so the archive count stays correct while archived notes are hidden (an older build counted archived notes out of the visible list, which by default excludes them and therefore always read zero). How many notes the current view holds is the dock's count label.
- **Markdown bodies** — headings, paragraphs, bold/italic/strikethrough, `code`, code blocks, ordered and unordered lists, `- [ ]` checkboxes, quotes, rules, tables and http(s)/mailto links. Opening a note shows the **rendered body** first; **double-click the body** (or hit `Edit` in the bottom-right) to switch to the fields, and `Preview` there goes back to the rendered view.
- **Quick capture** — "New" opens a note sheet with an optional title, required body, tags, six pastel colors and a width preset. The sheet starts out large (880×680, still centred on its scrim) and carries a grip in its bottom-right corner: drag it to resize with the pointer, or focus it and use the arrow keys — left/right change the width, up/down the height, `Shift` plus an arrow takes a bigger step, `0` restores the default, and double-clicking the grip resets it too. A size is clamped to stay inside the window with a 24px margin and never goes below 460×380. The size you choose is remembered on this machine and restored next time, and it is **that size** that is remembered: open the wall in a small window and the sheet shrinks to fit, then returns to what you actually picked once the window grows back. The body editor and the preview both fill the sheet instead of each carrying its own height cap. Saving while editing does **not** close the sheet: the write goes through, the status reads "Saved", and you can keep going or press `Close`.
- **Pin and archive** — pinned notes carry a coloured left rail and a star; archived notes hide by default, the "Archive" filter fetches them on its own, and "Clear archive" is a permanent delete.
- **Note actions** — hovering or keyboard-focusing a note reveals pin, resize, edit, archive and delete at its top-right; on touch devices they stay visible.
- **Search and sort** — live filtering over body, title and tags; order by pinned, created or updated.
- **Light and dark** — the frame uses only DSH theme tokens; note pastels are the plugin's own palette with dark variants.
- **Bilingual** — follows the DSH GUI language live, without a reload.
- **A real body editor** — a plain textarea plus a Markdown insert toolbar (h1–h3, quote, rule, code block, bullet/ordered/to-do lists, table, bold/italic/strikethrough/inline code/link, insert timestamp). The textarea takes all the height the sheet leaves it and scrolls inside when the text outgrows it, so a bigger sheet shows more of the note; `Tab` / `Shift + Tab` indents whole lines, and Enter continues a list (an empty item ends it). Inserting an item in the middle of an ordered list renumbers the tail, and `Tab` restarts the new child list at 1 while the parent list closes its gap. While a Chinese/Japanese IME composition is open every shortcut goes inert and neither the selection nor the caret is touched, so typing never loses characters.
- **Saves you can trust** — a failed save shows its error **inside** the editor sheet instead of behind it; an action pressed while another write is in flight is queued rather than silently dropped; leaving with an unsaved draft asks "discard the unsaved content?" first.
- **Refreshes in the foreground** — the wall re-reads on window focus, on tab visibility, and on a slow poll (and does no work when the revision is unchanged), so a note changed in another window or by the agent shows up on its own.
- **The disk is the only source of truth** — the Host no longer loads the whole wall into an in-memory cache at startup: every read (list, single note, counts, the poll) goes straight to the `.md` files. A title or body edited in an editor or by the agent's file tools therefore shows up on the next poll without restarting DSH, and the Host process does not pin every note body for hundreds of notes.
- **Model-visible** — optionally registers a `sticky_wall` tool, so "note that …" creates a real note; `list` scans notes, `read` returns one note's **full text and file path**, `create`/`update` write attributes or text, `move` places a card, `archive`/`delete` change state in batches, `arrange` tidies the wall (`group: true` clusters it by relation), and `link`/`unlink` create or remove undirected relations while `links` lists the graph (and `read` returns a note's neighbours). `create` accepts `links` too, so a new note is placed next to its first neighbour. An agent may also edit the backing `.md` with its file tools: since 0.11.0 the plugin registers the notes directory as an extra writable directory for every agent Session, so that edit no longer asks for approval each time (see [Data and permissions](#data-and-permissions)).

## Data and permissions

| Item | Detail |
|---|---|
| Data owner | Host. Notes and canvas placement are written to **real files**: one `.md` per note under `$DSH_HOME/sticky-notes/`, named after the note id (`<id>.md`, a UUID — the seeded welcome note gets a random UUID too and never claims `welcome`). A YAML frontmatter block at the top carries the attributes; everything after it is the body. Relations between notes live in a sibling `links.json`, never in a `.md`. |
| Data location | Follows `DSH_HOME` by default (falling back to `~/.dsh/sticky-notes`), overridable with `notesDir` as an absolute path or `~/…`. Notes span workspaces — they are personal data on this machine, not part of any project directory. |
| Network | No external requests. Browser ↔ Host uses the local DSH `/api` channel only. |
| Filesystem | Only the notes directory itself (the note `.md` files and `links.json`). A write goes to a sibling temp file and is then `rename`d over the target, so a note or the relation file is either the old one or the new one — never half-written. |
| Relations | `links.json`: plain JSON, a wall-level undirected edge list that can be hand-edited, backed up or put in Git. Caps: 2000 edges, 64 per note. A malformed, oversized or newer-version file is fail-soft on read (usable edges still show); a relation write refuses to overwrite it (`links-unreadable`) until it is fixed or removed. |
| Local preference | The note sheet's size lives in the browser's `localStorage` (key `skillre-sticky-wall.sheet-size`) and holds two numbers, width and height — never note text. It is a convenience only: a corrupt value falls back to the default size, and a browser that refuses the write (private mode, quota) does not stop the sheet from opening or saving. |
| Secrets | None. |
| Model-visible | Only when `enableAgentTool` is true (default): the `sticky_wall` tool, whose `read` returns a note's full text, file path and neighbours, and whose `links` action returns the graph. |
| Agent write cost | Reading a note needs **no approval at all** (reads are never sandboxed), and neither does writing one: the plugin registers the notes directory as an extra writable directory for **every agent Session** (the Host's `ctx.sandboxPolicy.registerWritableRoot`), so a native `edit`/`write` on a `.md` no longer triggers an escalation prompt under `workspace-write` while everything else stays confined. This needs a DSH whose sandbox policy exposes that registration (verified on 0.2.2-rc.5; an older DSH without it falls back to the prompt); a Session switched to `read-only` stays read-only; on Windows the extra grant applies to file tools only, not to sandboxed processes; the grant is runtime-only, so a new or resumed Session is registered again. |

### Where the files live

By default that is `$DSH_HOME/sticky-notes/` (`~/.dsh/sticky-notes/` when DSH sets no `DSH_HOME`), and `notesDir` can move it anywhere. Inside, it is one `.md` per note: plain Markdown that any editor can open, that `grep` can search, and that you can put in Git or a backup. The frontmatter block at the top holds the attributes; the rest is the body. After another tool edits a file, the wall picks the change up on window focus or the slow poll; the plugin keeps no cache of note content, so the next read is the file itself. A mangled frontmatter block never drops a note — see [Known limitations](#known-limitations).

Beside the notes sits a `links.json` holding the **undirected associations**. It is plain text as well — hand-editable, backup-friendly, Git-friendly. A broken relation file does not harm the notes: the usable edges still render and the rest is ignored; a relation write refuses to overwrite it until it is fixed or removed.

### Upgrading from 0.7

0.7.x kept the wall in a DSH storage domain (`$DSH_HOME/storages/skillre_sticky_wall/`); 0.8.0 uses the `.md` files above. **Nothing manual is required**: on the first 0.8.0 start, if the notes directory is still empty while the legacy domain holds notes, every note is converted to a `.md` with its attributes, placement, timestamps and id preserved — written into a sibling staging directory and published with a single `rename`, so a failure midway cannot leave a half-migrated directory. A `migration.json` marker beside the notes records when it happened and how many notes it carried.

- **The legacy data is not deleted**: the migration only reads the old domain, never writes back and never cleans up. To roll back, stop DSH, move the `sticky-notes/` directory 0.8.0 wrote aside, and reinstall 0.7.x — the old notes are still there, untouched.
- **A failed migration does not block opening**: nothing is written, the wall opens (empty rather than broken), and the next start retries.
- **Once you are satisfied**, the old `$DSH_HOME/storages/skillre_sticky_wall/` directory can be deleted by you.

## Configuration

Override by row id in the profile's `cordis.patch.yml` (a patch replaces the whole `config`, so omitted keys take their defaults):

```yaml
- id: skillre-sticky-wall
  name: '@skillre/dsh-plugin-sticky-wall'
  config:
    notesDir: ''
    maxNotes: 400
    enableAgentTool: true
    seedWelcomeNote: true
```

| Key | Default | Meaning |
|---|---|---|
| `notesDir` | `''` (empty) | Which directory holds the note `.md` files. Empty = follow the DSH home: `$DSH_HOME/sticky-notes`, falling back to `~/.dsh/sticky-notes` when DSH sets no `DSH_HOME`. An absolute path or `~/…` is accepted. Notes span workspaces. |
| `maxNotes` | `400` | Cap on live (non-archived) notes, 1–5000. Creating, unarchiving and batch-restoring all respect it; going over returns `sticky-wall/wall-full`, so archive or delete first. |
| `enableAgentTool` | `true` | Whether to register the model-facing `sticky_wall` tool. |
| `seedWelcomeNote` | `true` | Whether a brand-new empty wall gets one welcome note explaining the shortcuts. |

Pointing `notesDir` elsewhere means the plugin reads and writes only that directory and never touches the old one on its own. **Do not aim two running DSH instances at the same notes directory**: every read comes straight from disk, so an external edit is never hidden by a stale cache, but the two processes still rewrite whole note files (last writer wins per note, no merging). To share one set of notes, export/import them or sync through Git.

## Install

After development and test cleanup, **the user** chooses the source and confirms install/enable in the DSH Desktop Client or Web UI **Plugins** manager; no developer or agent preinstalls it into the user's profile.

- **In the plugin market**: add `https://skillre.github.io/dsh-plugin-market/index.json` under **Plugins → Discover → Index sources** (enable the experimental *Custom plugin markets* bundle first), then install the plugin from Discover.
- **npm (recommended, and the only source that supports in-place updates)**: enter the npm spec `@skillre/dsh-plugin-sticky-wall@<version>` in the install dialog.
- Not published: an absolute path to a built `.tgz` may be offered only after verifying that this manager accepts the source and the artifact is installable.
- This repository is a **self-contained** Git source: the built `lib/` output is committed and no `scripts.prepare` is declared, so an install runs no build script. The pinned spec looks like `git+https://github.com/skillre/dsh-plugin-sticky-wall.git#<commit>` and has been verified installable.

## Update and rollback

From the DSH `0.2.2` line, the plugin page has an official **Versions** section (`listVersions` / `updateBundle`) that can check and update in place. Whether a bundle gets it depends **only on the install source and package contents**, never on repository configuration:

| Install source | In-place update |
|---|---|
| npm registry (`@skillre/dsh-plugin-sticky-wall@<version>`) | Yes — the detail page shows a Versions section and updates in place |
| `git+https://…#<commit>` (this repository's market entry) | No — no Versions section; uninstall and reinstall |
| Local `.tgz` / `file:` | No — same as above |

Every `updatable` condition holds for this plugin: third-party bundle, registry spec saved under its own package name, valid SemVer, and no protected plugin-management row such as `@deepseek-ai/dsh-plugin-manager`. **Install by npm package name to get the official update path.**

Update semantics, stated plainly:

- **Upgrade only** — the UI never offers an older version than the installed one.
- A successful update stores an **exact version** in the profile dependency (even if it was a range); a restore after failure does the same.
- An update is remove-then-install: under HMR the reinstalled bundle can move to the end of the bundle list and change configuration-layer order.
- Failure is recoverable: a failed install, cancellation or boot failure restores the previous version; if the restore also fails the package is left uninstalled.
- A version that needs new build-script approval fails and restores the old version.
- `allow-version` exemptions exist only in the CLI and agent tooling, not in the plugin page.

- **Rollback**: npm versions are immutable. `npm deprecate` the faulty version and publish a fix; the user removes the faulty bundle in the plugin manager and reinstalls a known-good version (if the UI cannot pin an older one, the user decides the recovery channel).
- **Data compatibility**: from 0.8.0 the notes are `.md` files under `$DSH_HOME/sticky-notes/`, no longer a storage domain, so **rollback and backup are ordinary file copies** — duplicate the whole `sticky-notes/` directory before downgrading. The 0.7.x domain is left untouched by the upgrade, so reinstalling 0.7.x reads it as it was (see [Upgrading from 0.7](#upgrading-from-07)).
- **Uninstall**: see [UNINSTALL.md](UNINSTALL.md). Uninstalling the plugin does **not** delete the note files automatically.

## Display metadata (plugin card and detail page)

DSH reads the plugin card and detail page **without activating the plugin**, so these resources must ship in the package, in three layers:

| Layer | Files | Content |
|---|---|---|
| Card title/subtitle | `meta.title` / `meta.description` in `locale/en.json`, `locale/zh.json` | One line, <= 120 characters, plain text |
| Detail page | `meta.detail` -> `docs/DETAIL.md` / `docs/DETAIL.zh.md` | **Exactly one** `![alt](preview*.svg)` line |
| Developer docs | `README.md` / `README.en.md` (this file) | Install, configuration, compatibility, limitations |

- `locale/*.json` is resolved through the Node ESM resolver, so `exports` must declare `"./locale/*.json"`. Without it, `ERR_PACKAGE_PATH_NOT_EXPORTED` is thrown and DSH **swallows it silently**, leaving the card showing the bare package name with no diagnostic anywhere.
- `meta.detail` is new in DSH `0.2.2`: a package-relative Markdown path read from the **package directory** (not through exports), so `files` must include `docs`. Without `meta.detail`, DSH falls back to `README.md` — dumping this developer manual into the detail page, which is exactly what this version fixes.
- Preview images: `docs/preview.svg` (English) and `docs/preview.zh.svg` (Chinese), at the fixed 640x300 logical ratio (this repository uses 1280x600). Rules live in the fleet's `docs/display-contract.md`; the whiteboard registry is [docs/PREVIEW.md](docs/PREVIEW.md).

```sh
node scripts/preview.mjs check   # offline preview/locale check (`npm run check` runs it)
```

## Plugin market

The plugin is published to the market index this fleet generates:

- Index: `https://skillre.github.io/dsh-plugin-market/index.json`
- Entry: `@skillre/dsh-plugin-sticky-wall@0.1.2`, commit-pinned Git source (`83c932f`)
- Icon: `https://skillre.github.io/dsh-plugin-market/icons/sticky-wall.svg`

The install path was verified end to end: derive the spec from the live index, install into an isolated profile, `--dump-config`, bounded startup, live route (evidence in `docs/evidence/market-install-0.1.2.json`).

## Known limitations

- The wall is a scratchpad: body up to **200,000 characters**, title 120, up to 8 tags. The 200k figure is a **resource guard** (so one pathological note cannot drag the Host down), not a product limit — a note may be a short document.
- A single note file larger than **4 MiB** is **skipped, not read** (refused at the `readdir`/`stat` stage, before the parser sees it) with one line in the Host log. That guards against someone dropping a 200 MB file into the directory; it is not a normal note size.
- A broken frontmatter block **never drops the note**: the card still shows, the body still renders, the attributes fall back to defaults (yellow, unpinned, not archived, no tags, no placement) and the card carries a "Metadata issue" badge; the file's text is not discarded either. A frontmatter written by a **newer build** (a `schema` above this build's) reads as a normal card with that badge, and unknown keys are preserved on every rewrite.
- **The agent no longer pays a per-edit approval** (since 0.11.0): the plugin grants every agent Session write access to the notes directory, so a native `edit`/`write` on a note proceeds without a prompt under `workspace-write`. The trade-off is that **any Session's agent** on this machine may write the notes directory — which is the plugin's own data directory and holds nothing else. A `read-only` Session stays read-only, where a note can only be changed through the `sticky_wall` tool or an editor; a deployment without a file sandbox (`sandboxPolicy`) or with a DSH older than that registration falls back to the per-edit prompt.
- **Markdown is a deliberate subset**, not full CommonMark: headings (`#`–`######`), paragraphs and hard breaks, bold/italic/strikethrough/`***both***`, inline `` `code` ``, ``` / ~~~ code blocks (with an info string) and 4-space indented code, **indentation-nested** ordered and unordered lists, `- [ ]` checkboxes, **nestable** quotes, rules, pipe tables with column alignment, http(s)/mailto links and backslash escapes. **Not supported**: images, footnotes, or interactive checkboxes (they render as a read-only glyph).
  In the rendered body a heading's **level is shown as an indent**: level 1 sits on the text edge and each deeper level steps right, so all six levels stay distinguishable inside one card.
  Everything **under** a heading — the paragraph, the list, the quote, the code block and any deeper heading — inherits that indent, so the hierarchy does not collapse on the next line.
  A heading's **space above also follows its level** (about 1em at level 1 down to .62em at level 6, with .3em
  below), so a heading reads as the start of its section rather than the end of the previous one; the preview pane
  and the card share the same rules.
- **Indentation is structure**: two spaces per nesting level, and `Tab` / `Shift + Tab` re-level whole lines. Block markers are recognised at any indent, so indenting a line never silently un-syntaxes a heading or a quote. Nesting is capped at 12 levels so a pathological document cannot slow the render.
- **Raw HTML in a body is shown as text** — it is neither executed nor rendered. That is a safety decision, not a bug.
- Card width has only **three presets** (small/medium/large); there is no arbitrary resize. A drag keeps the card's existing tilt. This is about a **card on the canvas** — the only thing you can size freely is the note sheet.
- Tidy is O(n) spiral placement plus a spatial-grid collision check; the wall holds at most 400 notes, and a wall larger than the viewport needs panning or zooming out.
- The canvas is a flat plane: no grouping, layers or snap alignment, and no rotation gesture beyond the stored tilt. A connector is a single undirected relation — no arrows, relation types or edge styling; labels exist only as data written by the agent or by hand. Edges can be focused with `Tab`, selected with `Enter` and removed with `Delete`; the grid and list show degree badges.
- `links.json` lives next to the notes. If it is malformed, oversized or written by a newer build, reads still return the usable part (or an empty graph) and writes refuse to overwrite it; two DSH instances on one directory are last-writer-wins for it, exactly like whole-file note writes. Deleting a note prunes its relations; archiving keeps them but hides the lines by default, and a filter that hides either endpoint hides the line as well.
- Auto-framing has a legibility floor (42%): a large wall is centred rather than crammed entirely into view, so panning is expected. The reserved middle is sized for that **framing floor** (42%) rather than for 100%, so at every zoom level tidy keeps cards out of the space the greeting and the capture field occupy; a capture on a panned or zoomed wall avoids wherever the field currently sits. The greeting and the capture field are **page chrome**, so they keep a fixed size instead of scaling with the canvas.
- Placement is owned by the Host, but two windows open on the same wall each render their own snapshot and do not live-push the other's drags — they do refetch on focus and on the slow poll, so neither stays stale for long.
- Archived notes do not occupy a `maxNotes` slot, but restoring them does; a restore at the cap is rejected instead of silently overshooting.
- "Clear archive" is a permanent, irreversible delete.
- Batch archive/delete is all-or-nothing: one unknown id in the request rejects the whole batch.
- Files in the notes directory other than notes (a name that is not a valid `<id>.md`, a subdirectory, a stray `*.md.tmp`) are ignored rather than imported, with `links.json` as the one intentional exception; a temp file stranded by an interrupted write costs a little disk and never becomes a duplicate note.
- Verified against DSH `0.4.0-alpha.1`; no other DSH line is claimed.

## Compatibility

`engines.dsh` is only an install declaration, **not** compatibility evidence. This section records the DSH versions actually mounted, the verification date and the checks.

- **DSH `0.4.0-alpha.1`** (2026-12-24, isolated `DSH_HOME`): `npm run check` (typecheck, 638 tests, pack check) passed; after packing the tarball, installing it into a throwaway profile and booting the real Web app, all 68 browser UI checks passed, including the sidebar entry, note create/edit/archive, links, drag, zoom and theme switching, with 0 uncaught errors.

## Development

```sh
npm install
npm run check          # typecheck + tests + publication view
npm pack               # build the installable tarball
```

Package contents: `lib/` (built Host and Client artifacts with declarations), `cordis.patch.yml`, ``, `locale/*.json`, `icon.svg`, docs and license.

## License

MIT
