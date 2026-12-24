# Changelog

## 0.15.1

### Patch Changes

- Migrate the plugin to DSH `0.4.0-alpha.1` and React 19.

  **Why.** DSH `0.4.0-alpha.1` refuses plugins whose `engines.dsh` excludes it, and the Web client now supplies React 19. The old `>=0.2.2-rc.1 <0.3.0` requirement rejected the current runtime.

  **What changed.** Raise `engines.dsh` to `^0.4.0-alpha.1`, align the Cordis peer and development dependency with `4.2.2-alpha.3`, and move React development and type dependencies to 19.3, updating client components and tests to import the `JSX` namespace from `react`. React 19's scheduling also exposed and this release fixes three latent issues: same-tick duplicate saves now cross a synchronous fence, initial camera framing runs in the layout effect instead of a racing passive tick (and zoom buttons read the live camera zoom), and negative-zero layout rotations normalize to `0`. README and AGENTS compatibility notes were updated. Verified with `npm run check` (638 tests), an isolated DSH `0.4.0-alpha.1` Host API mount, and 68/68 real-browser UI checks. Note data and protocol are unchanged.

## 0.15.0

### Minor Changes

- Keep an ordered list's numbers honest while it is edited, and give every heading level its own vertical spacing.

  **Why.** Two editor habits were only half-implemented. Pressing Enter in the middle of a numbered list left two `3.` in a row, because the continuation read only the current line's number, and ending an empty item left a gap (`1. 3.`). Indenting an item with Tab carried its old number into the new child list (`  2.` instead of `  1.`). Separately, every heading in the preview had lost its top margin: the `:first-child` reset written for a card's very first heading started matching EVERY heading once 0.9.10 grouped blocks into outline sections. All six levels therefore sat 6.5px from the block above — the same gap as two paragraphs — and 4.5px from the text below, so a heading read as another bold line rather than the start of a section.

  **What changed.** The editor now understands an ordered list's **run** — the items one list owns — using the parser's own rules: items share a leading-indent column count, deeper lines belong to the item above, blank lines are transparent, and a fence indented under an item is skipped whole while a fence at the run's indent ends it. Structural edits restate the numbers of the affected runs. Enter shifts the tail by one; Enter on an empty item closes the gap; Tab and Shift+Tab renumber both the run the item left (which compacts, keeping its hand-written start unless the item that carried it moved) and the run it joined (which restarts at 1 when its first item moved in). Untouched runs are never rewritten, and the caret is mapped through the digit-length changes (`9.` to `10.`). `CONTINUE_ORDERED` now accepts 1–9 digits like the parser and the toolbar, so a four-digit marker keeps continuing.

  The heading rules scope the first-child reset to the outline's first heading and set the space above a heading per level (`1em` at level 1 down to `.62em` at level 6, `.3em` below, line height 1.4). A heading now belongs to the text it introduces while its section is separated from the block above. The Host's height estimate charges the same per-level margins, so a tidied wall still packs on an honest height.

  **Compatibility.** No data, storage, protocol or DSH API change. The editor work is pure client-side text editing; the spacing change is stylesheet-only plus the Host estimate that mirrors it, and the preview pane and the card share one set of rules. README (both languages) and the 0.15 design document were updated.

## 0.14.0

### Minor Changes

- Add a **Link mode** that makes the whole card a connector, so relations can be drawn with the mouse from anywhere on a note instead of only from the small edge handle.

  **Why.** 0.12.0 already supported dragging the edge handle (and `Shift` + dragging a card) onto another note, but the handle was a 22 px target that only appeared on hover. In a wall of cards it read as decoration, and the only obvious way to make a relation was the searchable picker. The gesture people naturally try — take a note and drag a line to another note — moved the card instead. The feature existed; it was not discoverable.

  **What changed.** The canvas dock gains a **Link mode** toggle (chain icon, next to Tidy). While it is on, a press that starts anywhere on a card draws a relation rather than moving the card; the whole card gets a crosshair and the edge handle stays fully visible. The in-flight rubber band, target ring and drop behaviour are the same pointer loop 0.12 already used, so a link-mode drag writes no React state per frame. A hint above the dock explains the gesture and offers **Exit**; `Esc` also leaves the mode, but only when no sheet owns the key. Leaving the canvas for grid/list drops the mode, so returning later never silently turns every card drag into a relation. The edge handle is now faintly visible at rest (`opacity .32`) and full on hover/focus, instead of fully hidden, so the shortcut is findable without entering the mode.

  **Compatibility.** No data, schema, protocol or Host change: `links.json` is exactly the 0.13 format and the mode is pure client interaction. The handle drag, `Shift` + drag, picker, `L` shortcut, edge selection and `Delete` all keep working; link mode is additive. README (both languages), the design document and the real-browser verification were updated.

# Changelog

## 0.13.0

### Minor Changes

- Make the association layer part of everyday use: a graph-aware tidy, relation-aware creation, a linked-notes panel in the note sheet, degree badges, and keyboard access to relations.

  **Why.** 0.12.0 could draw a graph, but the graph did not help you arrange, create around, or navigate it. "Tidy" scattered linked notes at random because it only knew about card areas; a note created next to a neighbour still landed beside the capture field; and a relation was only discoverable by clicking an SVG line. The relation data was already there, so this release spends it on the three places people actually use it: getting the wall in order, starting the next note near what it belongs to, and moving between connected notes while reading.

  **What changed.** `arrangeLayouts` accepts `{ group: true, links }`: it walks connected components (largest first, BFS from the highest-degree node inside each) and, after framing, prefers slots near already-placed neighbours before falling back to wall shape and clearance. The default tidy path is untouched and was verified byte-for-byte against the previous implementation (0/1/3/14/40/100-card walls); synthetic graphs improve their mean edge length by 31–42%. The `arrange` request, client API and `sticky_wall` tool expose the same `group` flag, and the dock's overflow menu gains "Tidy by links".

  `create` accepts `links: [id…]`: the Host validates every target before writing anything, anchors the new card's free-spot search on the first target's centre instead of the capture field, writes the note, then creates the relations; any failure removes the note and prunes the edges it had created. The tool's `create` accepts the same `links` array, so "make a note next to this one" is one call.

  The composer sheet gains a **Linked notes** block: neighbour chips navigate to that note (with the existing unsaved-draft confirmation), `×` disconnects, and `+ Link…` opens the picker. Cards and list rows show a `↔ N` degree badge; a focused card opens the picker with `L`; each edge's hit path is a labelled, tab-focusable button (`Enter`/`Space` selects it, the existing `Delete` removes it). `prefers-reduced-motion` now turns off the arrival, dim, hover and pending-line animations.

  **Compatibility.** No data format, schema or migration change: `links.json` is exactly the 0.12 format. `group` and `create.links` are optional request fields, and the default tidy produces the same bytes as before, so a 0.12 client keeps working against a 0.13 Host and vice versa. The new keyboard affordances are additive; pointer interaction is unchanged. README (both languages) and the design document were updated, including the deferred 0.13 items that remain out of scope (graph-only read-only view, relation types/arrows, label editor).

## 0.12.0

### Minor Changes

- Add a wall-level association layer: notes can be related by hand on the canvas, the graph persists in `links.json` beside the notes, and the agent can read and change it.

  **Why.** A sticky wall is a place to lay thoughts out, but related notes were only related in the user's head. The request was an infinite-canvas-style relationship layer: draw a line between two notes, see the lines, and click a note to see what it is connected to. Putting relations in a note's frontmatter would have made one endpoint own a symmetric fact, so the graph lives in one wall-level file instead: both ends see it, deleting a note prunes it once, and a later label/arrow mode needs no note migration. Notes stay exactly what they were — real Markdown files; linking never rewrites one.

  **What changed.** New `links.json` (`version: 1`, an array of `{ from, to, label? }`) with its own parser/serializer in `src/links.ts`. Edges are undirected and unique per pair (`edgeKey`), self-links are rejected, endpoints must be note files (archived counts), and the file is written atomically. Reads are fail-soft: a malformed, oversized or newer-version file yields the usable part (or an empty graph) plus a stable `linksError`; writes refuse to overwrite such a file (`links-unreadable`) until it is fixed or removed. Caps: 2000 edges, 64 per note, 80-character labels, 1 MiB file. The directory fingerprint now includes `links.json`, so an edit made in an editor or another window triggers the same foreground refresh a note edit does; deleting/clearing archived notes prunes their edges, archiving keeps them, and reads filter edges to notes that still exist.

  On the canvas, each card carries a small edge handle (inside the card, because the card clips its overflow). Drag it onto another card to connect, `Shift`+drag a card for the same without moving it, or click the handle for a searchable picker (keyboard/touch path). While dragging, a dashed rubber band is written imperatively (no per-frame React render), the target card gets a ring, and the drop writes an optimistic edge before the Host round trip. Clicking a card highlights its one-hop neighbourhood and dims the rest; an isolated card does not dim the wall. Clicking an edge selects it and the dock offers **Disconnect**; `Delete`/`Backspace` removes it. Curves are quadratic, deterministic per pair, leave each rotated card at its border plus a small gap, and keep a screen-constant stroke width at every zoom (0.35×–2×). Labels render only on the selected edge. A busy graph (>120 visible edges) switches to a quieter line weight.

  The `sticky_wall` tool gained `link`, `unlink` and `links`; `read` now returns the note's linked neighbours (id, title, label), and the rendered tool text names them. The card's accessible name includes its edge count. README (both languages), the known-limitations section, and `docs/DESIGN-links.md` were updated; the design document also records the implementation phases and the deferred 0.13 work (graph-aware tidy, badges, keyboard edge selection).

  **Compatibility.** No new dependency, service or DSH API. `links.json` is simply ignored by 0.11.x: its scan only treats `<id>.md` files as notes, so downgrading shows the wall without curves and leaves relations intact for the next upgrade. A wall with no `links.json` opens as an empty graph. Two DSH instances on one directory are last-writer-wins for the relation file, matching the existing whole-file note semantics. The UI never blocks on a broken relation file: the notes stay readable and the error token is available to the client.

## 0.11.1

### Patch Changes

- Let a double-click on the rendered note turn the reader back into the writer, and move the `预览` / Preview toggle out of the sheet head into the footer's right-aligned action row.

  **Why.** A note now opens as a reader (0.9.11), so the most common next action is "I want to change this" — but the way back was a button in the sheet HEAD while every other action (Cancel, Close, Edit, Save) lived in the footer. The toggle changed places with the state, and reading a note meant hunting for it. The canvas already uses double-click for "open this note", so the same gesture inside the preview is the shortest path from reading to writing.

  **What changed.** The composer's preview body handles a double-click by switching back to the editor; a Markdown link inside the preview is excluded, so double-clicking a link does not steal the click. The editor stays mounted while reading, so the switch keeps its selection: the existing hidden→visible focus restore focuses the same textarea with the caret where it was left. The standalone `预览` button is gone from the sheet head; the footer now reads `取消 / 预览 / 保存` while editing and `关闭 / 编辑` while reading, all in one right-aligned row. The footer already reserves room for the resize grip, so nothing overlaps it.

  **Compatibility.** No data, storage, protocol or DSH API change. The button keeps its accessible name, so callers that find it by name still work; only its position changed.

## 0.11.0

### Minor Changes

- Grant every live agent Session write access to the notes directory, so revising a note with the file tools no longer costs a permission prompt per edit.

  **Why.** `sticky_wall`'s `read` returns each note's real `.md` path, and the natural way to revise a note's prose is `edit` on that file. A Session started in another working directory runs under `workspace-write`, whose writable set is that Session's own directory, so the edit came back as `FS_SANDBOX_DENIED` with a one-shot escalation hint — and DSH deliberately grants no allow-always rule, so the user was asked again on every single edit. The recorded session shows what that costs: the agent weighed the prompt, judged a convenience append not worth interrupting the user for, and dropped the note instead.

  **What changed.** The Host's shared sandbox policy now learns about this one directory. On mount, and for each `agent/created` after that, the plugin calls `ctx.sandboxPolicy.registerWritableRoot(session, notesDir)`: that Session may then write the notes directory, while everything else stays confined exactly as before. Enrolment is per Session and idempotent; a resumed or forked Session is a new object and is enrolled again. The notes directory exists before the first grant is published, because the host resolves every extra root on every confined call — a grant pointing at a directory still being created would fail unrelated writes, not just note ones. Every registration is released with the plugin's Fiber.

  **Compatibility.** No new required service. A deployment without a file sandbox (no `sandboxPolicy`), or a DSH whose policy service predates `registerWritableRoot`, keeps the old behaviour: the wall works, a direct edit stays confined, and the per-edit prompt remains. A `read-only` Session stays read-only. On Windows the grant covers file tools only, not sandboxed processes. The README's "add the notes directory to your profile's `additionalWritableRoots`" workaround is gone — the plugin does it per Session by itself.

## 0.10.0

### Patch Changes

- Read the note wall from disk on every request instead of loading the whole directory into an in-memory cache at startup.
  
  **Why.** `open()` used to read every `.md` once and treat that map as the authoritative copy: the directory was never re-read, there was no file watcher, and `revision` was a counter bumped only by this plugin's own writes. A note edited behind the plugin's back — in an editor, by the agent's file tools, by another window — stayed invisible until DSH restarted, and the next write through the store could put the stale title/body straight back over the file. The same design also pinned every note body in the Host process for the plugin's lifetime.
  
  **What changed.** There is no note cache any more. Every read (the wall snapshot, one note, the counts, the poll) goes to the real files, so an external edit is visible on the next read and a write applies over the file as it is now instead of over a copy from startup. Reads keep nothing: hundreds of notes no longer hold their bodies in memory between requests, and the poll only `stat`s the directory. `revision` is now a fingerprint of the notes directory (each file's name, size, mtime, ctime and inode), so an edit made outside the plugin changes it and the wall reloads — the client side still only compares "same or not".
  
  **Trade-offs.** A full read parses every note file, so a wall read is now bounded by the files on disk rather than by memory; mutations that need the current wall (create's cap and free-spot search, restore, tidy, clear-archive) read it once. Multi-note operations (tidy, a batch archive, clear-archive) re-read each file immediately before writing or deleting it, so an external edit that lands mid-operation is preserved instead of being reverted by a whole-file write. A symlink is not treated a note: the directory scan lists regular files only, and the single-note read/delete/duplicate paths now agree. Cross-process writes are still last-writer-wins per note — the README warning stands, with the cache rationale replaced by whole-file rewrites.
  
  The Host-side `StickyWallStore` reads are now async (`list`, `read`, `counts`, `summary`, `revision`, plus a new `snapshot()`) and the transport's `WallActions` exposes `snapshot()`/`revisionOf()` instead of `list()`/`counts()`/`revisionOf()`. A caller that only uses the RPC or the agent tool needs no change.

## 0.9.11

### Patch Changes

- bce28a3: Let a heading's indent carry down to what it contains, and open an existing note as a reader.
  
  **The indent stopped at the heading.** 0.9.10 gave each heading level an indent step, but only on the heading's own line: the paragraph, list, quote or code block below it fell straight back to the card's left edge, so the hierarchy was gone by the second line. Blocks are now grouped into nested outline sections (`outlineOf`), the section carries the step, and everything inside it inherits — including deeper headings, whose own step is measured against the section that encloses them. A skipped level (`#` then `###`) still lands two steps in. The Host's height estimate tracks the same levels, because the tidy pass packs on it and indented text wraps sooner.
  
  **The note sheet opened as an editor.** Opening a note to READ it put a textarea of Markdown in front of the reader, and the only exits were Save (which also closed the sheet) or Cancel. An existing note now opens in the rendered view with `编辑` in its footer; `预览` in the head goes back. Saving an edit keeps the sheet open and the text on screen — status reads "已保存", the unsaved baseline moves with the save — instead of closing the sheet and making a second thought cost a second round trip. Creating a note still closes, because the new card's arrival on the wall is the confirmation.

## 0.9.10

### Patch Changes

- 47f7d67: Show a heading's level as an indent step in the preview.
  
  All six heading levels used to render flush left, so a note with `#`–`######` read as six ordinary lines and the hierarchy was invisible. The type scale could not carry it: a note is a card, so the tags are capped at h6 and levels 4-6 all arrive as h6 with the same size — those three were literally identical.
  
  The renderer now passes the author's own level through as `data-level`, and the stylesheet indents each level one step further than the one above (`.7em` per level, level 1 staying on the text edge as the outline's own left margin). `padding` rather than `margin`/`text-indent` so a wrapped heading keeps the step on every line, and the step is in `em` so it follows the card's font size; at the smallest width preset the deepest level still leaves more than half the text column.

## 0.9.9

### Patch Changes

- fb596cf: Stop the build envelope from injecting two tabs into every line Enter creates.
  
  The real cause of "after Enter the new line is two indent levels deeper than the one above", and of the tabs that have been accumulating in notes since the first release. It was never in the editor: it was in `scripts/build-client.mjs`.
  
  esbuild prints a `\n` inside a template literal as a real newline, so a bundled line can be a line INSIDE a string the code builds at runtime. The envelope pass then prepended two tabs to every body line to make the wrapper read nicely — which put two tabs inside those strings. The Enter continuation template is `` `\n${marker}` ``, so the shipped code ran `` `\n\t\t${marker}` ``: every Enter inserted a newline plus two tabs before the marker, i.e. exactly two indent levels of drift. It also corrupted the blockquote join, the divider, the table skeleton and the code fence inserted by the toolbar.
  
  The bundle is now embedded verbatim and the build fails if the body is rewritten. A new bundle test pins it from the shipped bytes: no factory-body line may start with a tab (esbuild indents with spaces), and the Enter template must still begin with a bare newline.
  
  Verified in the real app (owned DSH profile, headless Chrome, 0.9.9 candidate tarball): Enter on a flush bullet now gives a flush item, Enter on a `\t\t` item keeps exactly `\t\t`, Shift+Tab on a flush line stays flush, and Enter-type-Enter stays on one level. None of the 444 unit tests could have caught this — they exercise the source, not the package.

## 0.9.8

### Patch Changes

- 37c6aa0: Make Enter and Tab keep the line's own kind of indentation, not just its width.
  
  0.9.7 fixed the paint (a tab now renders at the editor's `tab-size` of 2, so
  `\t\t` finally looks like the two levels it is measured as) but it also made
  every new line come out in SPACES. On a tab-indented note that meant the line
  after Enter had the right level and the wrong type: the writer asked for the
  indent to match the line above and it visibly would not.
  
  Enter now copies the previous line's prefix byte for byte — tabs stay tabs,
  spaces stay spaces, mixed prefixes are left alone — and Tab/Shift+Tab re-emit one
  level in the line's own unit (`\t\t` → `\t\t\t` → `\t`) instead of rewriting it
  into spaces. The two directions are still exact inverses, and the earlier fix
  that actually removed the misalignment — `tab-size` equal to `INDENT_WIDTH` —
  stays in place, so a tab and a space-indented sibling still land on the same
  column.

## 0.9.7

### Patch Changes

- b2cf4da: Make a tab paint as one indent level, so tab-indented notes stop drifting out of alignment.
  
  The editor measured a tab as `INDENT_WIDTH` (2) columns but the browser painted it at its default `tab-size: 8`. A `\t\t` prefix therefore LOOKED sixteen columns deep while Enter, Tab, Shift+Tab and the parser all called it four, so:
  
  - Enter continued such a line at sixteen columns, and the new item never lined up with a space-indented sibling;
  - the next Tab rewrote it to six columns — a ten-column jump to the LEFT, which is the "the indent unit is inconsistent" report.
  
  The editor now declares `tab-size` equal to its own step, measures a tab to the next tab stop (matching the paint), and emits every line it creates — after Enter, after Tab/Shift+Tab, and from the toolbar — as spaces at the same column. Existing tab-indented notes keep their nesting level and converge onto the space grid on the next edit, so nothing has to be migrated by hand.

## 0.9.6

### Patch Changes

- Fix the indentation step changing size mid-edit.
  
  0.9.5 derived the nesting unit from the document on every keypress, which is
  self-referential: Tab changes the document, so the next Tab measured a different
  document and stepped differently. Measured on a bullet, six consecutive Tabs
  produced indents `[0, 2, 4, 8, 12, 16]` — steps of `[2, 2, 4, 4, 4, 4]` — and
  Tab-up then Shift+Tab-down did not retrace each other, which is what made the
  two directions feel like different units.
  
  The step is now a constant (`INDENT_WIDTH`), so both directions are exact
  inverses: Tab n times then Shift+Tab n times returns to the starting indent. A
  line that sits between levels is snapped onto the grid instead of gaining an
  arbitrary offset, so Tab from 3 columns lands on 4 and Shift+Tab from 3 lands
  on 2 — every stop is a whole level the renderer reads as nesting.
  
  Enter continuation is unchanged and pinned by a test: it continues a list at the
  same indent as the line above, and Tab then moves by the same step Enter used.

## 0.9.5

### Patch Changes

- 5cd4260: Fix Markdown editing after Chinese IME input, and six related editing/data defects.
  
  **The reported bug: Enter after typing Chinese lost the list indent.** The IME
  guard's `justEnded` latch was cleared only by a `keyup` on the textarea, which a
  candidate committed with the MOUSE never produces. The latch stayed armed and
  swallowed every following shortcut — Enter, Tab, Shift+Tab, Escape, Cmd+S and
  Cmd+Enter — so the browser inserted a bare newline with no `- ` marker and no
  indent, and the list broke into a paragraph. The latch is now one-shot (consumed
  by the single keydown it guards) with a task-scoped expiry as the backstop.
  
  **Enter/Tab now follow the document's own indent grid.** Tab always added two
  spaces, so a 4-space note nested to 6 — between its own levels — and Shift+Tab
  walked 4 → 2 → 0. The step is measured from the document and only widens when the
  note is consistently on a 4-grid.
  
  **Saving no longer rewrites the body.** `saveDraft` trimmed it, which ate trailing
  blank lines (paragraph breaks) and a leading 4-space indent (a code block), and
  because every save resends the whole body, editing only the title rewrote it too.
  The store's documented contract is that a body is never trimmed.
  
  **An existing note can be saved empty again.** The Client rejected an empty body
  for every save, though `update` deliberately allows clearing a card back to a
  title-only note; the editor was left unable to save at all.
  
  **Tags round-trip losslessly.** The field was split on whitespace, so a tag
  containing a space (`hello world`, which the store accepts) was torn in two by the
  next save. Commas are now the only separator.
  
  **The width chosen while creating a note is applied.** `NoteInput` carries no
  width, so the composer's S/M/L buttons were silently ignored on create.
  
  **The editor's markers match the parser's.** Pressing H1 on a `#####` line produced
  `# ##### five`, bullet on `1234. item` produced `- 1234. item`, and italic emitted
  `_`, which the parser refuses next to a word character (`ab_cd_` stayed literal,
  `__` rendered bold). Heading levels, ordered-marker digits and the divider are now
  stripped the way the parser reads them, and italic emits `*`.
  
  **Inline rendering is linear again.** A body of unmatched brackets — legal at the
  documented 200k limit — took 57 SECONDS to render one card, freezing the sidebar
  with no error. A failed closer is now memoised and the link/autolink patterns run
  sticky instead of slicing the remainder per candidate: 57,391ms → 463ms.
  
  **Frontmatter cannot silently eat a note.** A file that merely started with a
  horizontal rule and held another one further down was read as frontmatter,
  discarding everything between them; the next write made it permanent. Such a file
  is now kept whole as the body. Unknown keys are unquoted on read, so a quoted value
  no longer gains a fresh pair of quotes per save (39 → 110 → 358 bytes over six
  saves, on its way past the 4 MB cap where the note disappears).
  
  **An over-limit hand-written body is now editable.** `load()` checked only the file
  byte cap, so a body past `LIMITS.body` loaded fine and then rejected every update
  carrying it back. It is flagged on the card and may be shortened.
- d3a113e: Fix three data-loss defects in the 0.8.0 recovery path.
  
  All three are silent: nothing throws, nothing is logged, and the user simply
  finds notes missing. They only fire on the upgrade path, which is why the editing
  fixes did not touch them.
  
  **The recovery no longer deletes the user's own `welcome` note.** `welcome` is a
  legal note id that a 0.7.x wall could genuinely own, and one real wall does — the
  note there is a work memo, not the seed. The recovery skipped any id whose file
  already existed (0.8.0's seed occupied that name) and then unconditionally removed
  `welcome.md`, so the note was destroyed by the function whose job is to rescue it.
  A file is now replaced or removed only when its text carries the seed's own copy.
  
  **A failed migration is retried again.** The comment promised that a failed
  migration leaves the legacy wall untouched and the next start retries, but the
  seeding that ran immediately afterwards wrote a `.md` into the directory —
  and `isAlreadyPresent` reads any `.md` as "already migrated". One transient read
  error therefore hid the user's whole 0.7.x wall permanently. Seeding is now
  skipped when the migration failed, so the directory stays empty and the retry runs.
  
  **A wall whose attributes the format normalizes now migrates.** The read-back check
  compared the raw legacy note against the parsed file, but the writer normalizes
  tags (lowercase, collapse, truncate, cap), the title (collapse, slice) and line
  endings while the legacy reader passes them through. Any uppercase tag, ninth tag,
  over-long title or `\r\n` body therefore failed verification — deterministically,
  so the retry never converged and (with the defect above) the notes stayed
  stranded. The comparison now tolerates exactly those documented normalizations.
  Real corruption is still caught: a `NaN` coordinate serializes as `x: NaN` and
  parses back as `0`, and that still aborts the migration.
  
  **The recovery path could never find its input.** `legacyNotesDirOf` applied
  `dirname` twice, so `<DSH_HOME>/sticky-notes` resolved to
  `<parent-of-home>/storages/...` instead of `<DSH_HOME>/storages/...`. The lookup
  hit ENOENT, the migration reported `already-present`, and every user's quarantined
  notes stayed on disk untouched — the whole recovery was dead code in the shipped
  configuration. The tests missed it because they build the path by hand and call
  `migrateNotes` directly.
  
  Verified against a real 0.8.0 incident: a copy of a live wall with 14 quarantined
  records recovers all 14, and `welcome.md` holds the user's memo rather than the
  seed. Typecheck and 435 tests pass.

## 0.9.4

### Patch Changes

- Fix the centre tally reporting `0 archived` on any wall that had an archive.
  
  The archived number was derived from the rendered note list. That list is a
  projection of the last request, and the default request excludes archived notes,
  so the expression `notes.filter(n => n.archived).length` was structurally zero
  on every normal wall — a wall holding eight archived notes read "14 notes ·
  0 archived". The same defect hid the clear-archive action, which is gated on that
  count and was therefore unreachable in the only place a user would look for it.
  
  The Host now reports the wall's real composition (`total`/`live`/`archived`)
  counted over every stored note, and the Client renders that instead of counting
  its own filtered list. The tally describes the wall while the dock's count label
  continues to describe the current view, so searching no longer produces nonsense
  like "1 note · 8 archived".
  
  Also fixed in the same area: a wall whose notes are all archived said "no notes
  yet", which was false and hid the way back to them. It now says the notes are in
  the archive and names the "Show archived" toggle.

- Size the centrepiece reserve for the framing floor, so a tidied card can no longer
  graze the capture field at low zoom.

  0.9.3 made the centrepiece keep its natural **screen** size at every zoom, but its
  reserve stayed a constant sized for zoom 1. Those two only agree at 100%: a
  screen-fixed 508px field covers `508 / zoom` world pixels, so below about 77% it
  needed more clearance than the reserve granted. The real-UI harness measured the
  result — one or two tidied cards clipping the field by roughly 9x17px — and it
  reproduced intermittently, because a 14-card wall frames at 74–78%, right on the
  boundary.

  `CENTRE_RESERVE` is now `605x200`, the smallest rectangle that still contains the
  painted HUD at the 42% framing floor (`280 / 0.42 ≈ 667` is the strict bound; 605
  is the measured point where a 100-card wall still frames with a 508x168 screen
  hole). It stays a constant, because deriving it from the live zoom would let the
  reserve, the wall's size and the framing zoom chase each other and would turn a
  persisted placement packed clear at 100% into an offender at 50%. The cost is
  accepted and visible: the wall frames slightly lower than before.

- Make the derived preview spiral grow with the note index regardless of card width.

  `previewLayout` computed its start radius from the CARD's own half-diagonal, so a
  narrow note could be placed nearer the middle than a wide note with a lower index
  — radii stopped increasing with the index. The old reserve's numbers happened to
  keep that inversion invisible; resizing the reserve for the framing floor exposed
  it (index 2 landed at 819px inside index 1's 831px). The radius now reserves for
  the widest preset, so it depends on the index alone.

## 0.9.3

### Patch Changes

- Keep the wall's centrepiece at a fixed size while the canvas zooms.
  
  The greeting, the tally and the quick-capture field are page chrome pinned to the
  viewport's middle, but they were counter-scaled by `min(1, zoom)` so their WORLD
  footprint stayed constant. That made the packer's reserve a tidy invariant, and
  it was the wrong trade: framing a large wall zooms out to the 42% legibility
  floor, where the capture field was drawn at 42% of its size — an input box that
  reads as broken rather than as a zoomed view.
  
  The centrepiece now keeps its natural size at every zoom and `applyCamera` writes
  only the centring transform. Two knock-on changes keep the placement guarantees
  honest:
  
  - The reserve still reports the documented constant half-extents. Deriving it from
    the zoom would feed back: a bigger reserve packs a bigger wall, which frames at a
    lower zoom, which reports a bigger reserve again. Placements are persisted, so a
    size that moves with the camera also turns a card packed clear at 100% into an
    offender at 50%.
  - `revealBox` now measures the painted field box in screen space instead of
    extrapolating it from the old counter-scale, so a revealed card stays clear of
    whatever is actually drawn.
  
  Consequence worth knowing: at a deep zoom-out a card can pass beneath the fixed
  overlay. That is normal behaviour for page chrome over a canvas, and the capture
  field remains clickable because the overlay's wrapper ignores pointers.
  
  Tidy now packs against the documented reserve rather than the camera-derived one,
  so a repack no longer depends on the zoom the user happened to be at.

## 0.9.2

### Patch Changes

- 6dc2f7b: **Markdown 编辑与预览的完整修复：缩进成为结构，一次按键不再能卡死侧栏。**
  
  ## 严重缺陷：一次 Tab 就能永久冻结侧栏
  
  `parseBlocks` 的引用分支用 **trim 后的行**判断 `>`，却用 **原始行**在循环里匹配。任何以空格或 Tab 开头的引用行（`  > text`）都会进入该分支，而内层循环永远匹配不上，`index` 不推进 —— **死循环**。
  
  这不是理论问题：编辑器在引用行按一下 `Tab` 就会产生 `  > text`。而这个解析器在**每次渲染**都会被调用（卡片正文、卡片 `aria-label`、列表行摘要），所以一旦这样的值被保存，整面墙永久白屏，刷新也无法恢复，只能手改磁盘上的 `.md` 文件。
  
  - 修复：解析器重写为「逐行推进 + 显式前进保证」，并在 `parseRange` 里强制 `next > index`。**60,840 组**标记组合的模糊测试零卡死、零异常。
  - 同时修复同类隐患：块级标记一律在**去掉前导空白后的行**上识别，判断与匹配使用同一份行，不再存在两套基准。
  
  ## 缩进现在是结构，而不是噪声
  
  旧解析器把每行 `trim()` 后才判断结构，缩进信息在解析阶段就丢失了 —— 这是「预览没有缩进效果」的**根因**，不是渲染层缺 CSS。
  
  - 列表**按缩进嵌套**：每层 2 个空格，无序/有序/待办可任意混嵌。
  - 引用**可嵌套**（`> > x` 渲染成嵌套 `<blockquote>`）。
  - 列表续行并入所属条目，不再被劈成「列表 + 段落 + 列表」三段。
  - 松散列表（条目间有空行）保持为**一个**列表。
  - 新增 **4 空格缩进代码块**，并支持带 info string 的围栏（` ```js title=x ` 以前会让围栏识别失败、代码泄漏成段落）。
  - 管道表格支持 `:---` / `---:` / `:---:` 列对齐，有序列表支持非 1 起始编号。
  - 嵌套深度上限 **12 层**：4000 层嵌套引用的解析从 6 秒降到 58 毫秒，病态文本不再拖慢渲染。
  
  ## 编辑器交互
  
  - `Tab` 在空行不再写入不可见的纯空白；`Shift + Tab` 退格对齐到缩进单位倍数，不再残留 1 个空格。
  - 回车在段落续行时保留缩进；在空列表项上正确结束列表（不再留下空行劈裂列表）；围栏代码块内回车不再误续列表；引用内回车续写 `> `；表格行回车续一行同列数的空行。
  - **切换预览不再丢失光标**：编辑器保持挂载、只切换可见性，切回时光标与选区还在原处。
  - **`Cmd/Ctrl + Enter` 不再保存两次**：以前编辑器和便签纸都会处理该快捷键，一次按键创建了两张重复便签。
  - 工具栏文案接入共享语言字典，不再与 `text.ts` 里的两套文案并存。
  
  ## 预览面板样式
  
  `.skw-md-*` 的配色全部依赖 `--skw-note-ink` / `--skw-note-accent`，而这些变量只定义在便签卡上。预览面板不在便签卡内，变量为空，`color-mix()` 整条声明失效 —— 引用竖线、分隔线、表格边框**全部消失**，行内代码背景变透明。新增一层中间变量（`--skw-md-*`）默认取主题 token、便签卡内覆盖为自身配色，使两处渲染都完整，同时保证便签卡外观零变化。
  
  ## 行内语法
  
  - `***加粗斜体***` 不再渲染成 `*<strong>x</strong>*`（星号泄漏）。
  - `snake_case_name` 不再把 `_case_` 渲染成斜体。
  - 支持反斜杠转义（`\*不斜体\*`）。
  - 未配对的 `**` 保持字面量，不再产生空的 `<em>`。
  - 自动链接不吃掉句末标点；链接目标支持一层配对括号（维基百科式 URL）。
  
  ## 卡片高度估算
  
  `estimateHeight` 以前按「源码行数 − 标记前缀」估算，与真实渲染结构脱节：嵌套列表、代码块的 padding/边框、表格行高都看不见，估低了就会让「整理」后的卡片重叠。现在解析器抽成 Host/Client **共享的无 React 模块**，高度估算与渲染使用**同一个解析结果**。24 张混合嵌套内容的卡片整理后零重叠。
  
  ---
  
  **已知的行为变化**：`#`–`######` 全部标题层级现在都被识别（以前 `#####` 会被当成段落），代码围栏接受任意 info string。这些是修正，不是退化，但会改变既有便签的渲染结果。

## 0.9.1

### Patch Changes

- Fix a test-suite failure on Node 26. The composer's size-preference tests read the ambient `window.localStorage`, which a Node 26 test run does not provide, so every test in that file failed on that Node line even though the plugin behaved correctly. The tests now install a deterministic in-memory storage, and a new test pins the real requirement: opening the composer where no storage exists falls back to the default size and resizing still works.

## 0.9.0

### Minor Changes

- The note sheet is now large by default — 880×680, still centred on its scrim — so writing a few paragraphs no longer means scrolling inside a small textarea while most of the window sits empty. Drag the grip in the bottom-right corner to resize it with a pointer, or focus the grip and use the arrow keys: left/right change the width, up/down the height, `Shift` plus an arrow takes a bigger step, and `0` restores the default; double-clicking the grip does the same. A resize is clamped so the sheet always fits the window with a margin, and it never shrinks past the size at which its controls still fit. The size you picked is remembered and restored the next time you open the sheet, and only your own preference is stored — open the wall in a small window and the sheet shrinks to fit, then returns to the size you actually chose when the window grows back. The body editor and the preview now fill the sheet, so a taller sheet shows more of the note instead of leaving that space unused.

## 0.8.2

### Patch Changes

- **修复 0.8.0 的迁移 bug：升级后旧便签看不到（数据从未丢失）**
  
  **根因一：迁移读不到任何记录。** 0.8.0 打开旧 storage domain 时把表声明成 `tables: { notes: {} }`，没有 `valueSchema`。DSH 的 storage 在加载每条记录时执行 `tableSpec.valueSchema.parse(raw)`，于是**每一条都抛错**；又因为声明了 `invalidRecords: 'backup-and-skip'`，后端把每条便签改名成 `<id>.json.bak.<时间戳>` 并当作不存在 —— 迁移读到 0 条，墙面被判定为全新空墙。
  - 修复：声明真实的宽松 zod schema。它的职责是**读取退役格式**而不是校验它，所以缺字段的记录带着默认值迁移，不会被隔离。
  
  **根因二：种子便签会覆盖用户同名便签。** 种子便签原本使用固定 id `welcome`，而 0.7.x 的旧种子正好也叫这个名字。恢复后一旦再播种，就会**直接覆盖用户的真实便签** —— 这正是事故第二次重启时发生的事。
  - 修复：种子便签改用随机 UUID，永不撞名。
  
  **自愈：受影响的用户装 0.8.1 后会自动恢复。** 0.8.0 留下的墙「看起来已迁移」（只有那张种子便签），修正后的迁移本会拒绝运行、把真实便签永久留在 `.bak` 里。现在会识别这个特征（仅有一个种子欢迎便签），直接从 `.bak` 读回记录写成 `.md`，然后删除种子便签；**绝不覆盖用户已有的任何 `.md`**。
  
  **为什么测试没抓到**：之前所有迁移测试都用 `readLegacy: async () => [...]` 直接注入数组，绕过了真实 domain 的加载路径。新增 `tests/legacy-reader.spec.ts` 驱动**真实 domain 契约**，并新增 5 项自愈测试；两者都已验证：把修复回退后测试立即失败。端到端脚本此前**完全不覆盖迁移**（`legacy-*` 计数为 0），现在会在首次启动前种入 legacy 记录并断言全部迁移。

## 0.8.0

### Minor Changes

- 便签从 DSH storage domain 搬到了真正的 Markdown 文件，并把编辑器与保存可靠性一起重做。
  
  - **一张便签 = 一个 `.md` 文件**：便签不再存在 storage domain 的 JSON 记录里，而是 `$DSH_HOME/sticky-notes/` 下的 `<id>.md`，文件顶部的 YAML frontmatter 带 `id`/`schema`/`title`/`color`/`tags`/`pinned`/`archived`/`width`/`x`/`y`/`rotate`/`created`/`updated` 十三个属性，其后就是正文。它是用户的普通文件：任何编辑器都能打开，可以 `grep`、可以进 Git、可以直接备份。写入走「同目录临时文件 + `rename`」，一条便签要么是旧的要么是新的，不会是写了一半的。
  - **保留看不懂的东西**：更新版本或用户自己手写的 frontmatter 键会原样保留并在每次重写时写回；`schema` 比本版本新的文件会读成一张带「元数据异常」角标的卡片，而不是被静默改写或丢弃。frontmatter 写坏时也一样 —— 卡片照常显示、正文照常渲染、属性退化成默认值并挂角标，整份文件内容不会丢。这条 fail-soft 契约以前是 storage domain 的 `invalidRecords: 'backup-and-skip'` 白送的，现在由解析器自己保证。
  - **正文上限从 4000 字符提到 200,000**：便签现在是文件而不是 JSON 记录，一条便签可以是一篇短文。20 万是**资源护栏**而不是产品定位；另外单个便签文件超过 4 MiB 时会在读入前就被跳过（不交给解析器），并在 Host 日志里留一行说明。
  - **一次性迁移，且可回滚**：0.8.0 第一次启动时，如果便签目录还是空的、而旧 domain 里还有便签，就把每一条都转成 `.md`，属性、摆位、时间戳和 id 全部保留。写入同级暂存目录再一次性 `rename` 发布，所以中途崩溃不会留下半截目录；发布后还会逐条读回比对，确认字节真的 round-trip。迁移只读旧 domain，**从不删除也不回写**，所以回装 0.7.x 仍能读到原来的便签；迁移失败时什么也不写，墙面照常打开（空的而不是坏的），下次启动重试。成功后在便签旁边写一个 `migration.json` 记录时间和条数。
  - **新增配置键 `notesDir`**（默认为空 = 跟随 DSH home，回落 `~/.dsh/sticky-notes`；可写绝对路径或 `~/…`）。便签跨 workspace 共享。`maxNotes`、`enableAgentTool`、`seedWelcomeNote` 三个键不变。
  - **客户端编辑器重做**：正文编辑器加了 IME 安全的组合保护（组合期间所有快捷键静默、选区与光标不动，中文/日文输入不再丢字）、Markdown 插入工具栏（一～三级标题、引用、分隔线、代码块、无序/有序/待办列表、表格、粗体/斜体/删除线/行内代码/链接、插入当前时间）、随内容自动增高（超过视口 60% 后改为内部滚动）、`Tab`/`Shift + Tab` 整行缩进、回车自动续写列表。同时把 Markdown 摘要改成真正的纯文本 digest：列表行、aria-label 和搜索里不再看到 `##`、`**`、`- [ ]` 和表格竖线。
  - **可靠性修复**：保存失败的错误现在显示在编辑面板**内部**（以前显示在面板背后的页面横幅上，等于看不见）；上一个写入还没回来时的操作会**排队**而不是被静默丢掉（丢掉的那次拖动随后会被 reload 打回原处，而且没有任何解释）；有未保存草稿时离开会先问「放弃未保存的内容？」；墙面现在在窗口重新获得焦点、标签页重新可见以及一条慢轮询上刷新，每次只问 Host 的 revision，未变化就完全不碰 React state，所以 agent 或另一个窗口的改动会出现，但不会打断正在组合的输入法。
  - **agent 访问方式变了**：便签是文件，所以 agent 可以直接 `read` 便签文件（读不经过沙箱、不需要批准）；但用原生 `edit`/`write` 改便签文件在 `workspace-write` 下**第一次会被拒绝一次**，需要逐次调用带 `sandbox_permissions: danger-full-access` 和理由才放行 —— 除非用户把便签目录加进自己 profile 的 `additionalWritableRoots`。这条摩擦如实写进了 README，而不是含糊成「无缝」。
  - **`sticky_wall` 工具扩容**：新增 `read`（返回一条便签的**全文**和 `.md` 文件路径 —— 以前模型只能看到 140 字符的摘要，想展开一条便签还得让用户贴回来）和 `move`（摆一张卡片的位置）；`list` 现在真的遵守 `includeArchived`（以前这个参数被声明却忽略，工具自己的描述是假的）；`archive` 现在**必须**显式给出 `archived` 布尔值 —— 一个破坏性开关不能有默认值，模型本来是想恢复一条便签、只是没写这个字段时，以前会把它重新归档，正好做了反方向的事。

## 0.7.0

### Patch Changes

- A note captured from the centre field no longer lands behind that field.

  - The clear rectangle around the centrepiece now carries a **world position**, not only half-extents. The centrepiece is a screen-space overlay, so as the paper pans and zooms the patch of world it covers travels with it; the Host used to keep the world **origin** clear instead, and on a moved camera that is a different place entirely. A capture was therefore placed beside a point the user could not see.
  - The reveal no longer centres a new card on the viewport middle. That middle is exactly where the capture field is drawn, so "bringing the card into view" put it directly behind the field the user had just typed into. The card is now shown in the free space **beside** the field (above, below, left or right), choosing the side that needs the least camera movement, and zooming out only when no side fits.
  - Measured on the shipped build: the defect reproduced at **41% of the new card's own area** overlapping the field on the default camera, and 6 of 10 probed camera states left the card behind the field or off screen. After the fix all 10 land clear and on screen.
  - Tidy still anchors its contour on the origin, deliberately: it refits the camera afterwards, which puts the centrepiece back over the origin. Only the single-card placement follows the field's live position.
  - New regression coverage drives the real UI with a **panned** and a **zoomed** camera and measures the painted rectangles, because the old suite only ever captured on the default camera — which is why this shipped.

## 0.6.0

### Minor Changes

- Contour packing: a tidied wall is now a compact composition instead of a small ring seen from far away.

  - Tidy packs against the reserved rectangle's own **contour** instead of concentric circles. A ring's first radius is the reserve's half-DIAGONAL, so the innermost cards sat at the rectangle's corner distance in all four directions — including the four where the rectangle is barely one card away. A contour keeps each card one half-size from the reserve, so the same fourteen notes now fill **1261x705 instead of 1645x1794**.
  - Every candidate slot is scored by the **zoom the whole wall would need** in a reference viewport, then by how **window-shaped** the wall becomes, then by how **evenly spaced** it is. Packing for the frame rather than for the slot is what turns the result from a disc into a wide, low cluster: a 14-card wall now frames at **84% instead of 36%**, and the live 8-note wall at **86% instead of 51%**.
  - The contour grows its height faster than its width until it matches the reference window's aspect, so extra frames add room on the short edges where cards are useful rather than lengthening the left and right columns.
  - A never-placed note's derived position is now a **squashed** golden-angle spiral (1.4:1), so a wall written before the canvas existed also renders wide and framable instead of as a circle.
  - Centring now alternates the exact shift with a reserve repair until the shift is negligible, then settles any remaining violators without shifting. A single shift left a 20-card wall ~56px off centre.

## 0.5.0

### Minor Changes

- Ring-packed wall, a visible capture landing, and a compact dock.

  - The clear area around the centrepiece is now a **rectangle** measured against each card's edge, and it stays constant in world space at every zoom (the centrepiece counter-scales below 100%). A card can no longer sit behind the capture field, and dropping one there pushes it clear.
  - The dock keeps only the frequent actions — search, filters, three icon view buttons, zoom, tidy, new — with sort, show-archived and clear-archive in an overflow menu. One centred row that cannot overflow the page; the zoom readout is itself the reset button.
  - Creating a note places it in the **nearest free gap** instead of leaving its placement to an index-derived spiral that grew outward. The card pops in, holds a ring for 0.9s, and the camera glides to it (zooming out only as far as it takes) when the gap is outside the viewport.
  - Tidy packs the wall into **concentric rings** rather than a phyllotaxis first-fit spiral, which saturated at ~25% of the available area and spread fourteen cards over ~2700px. The same wall now fits in ~2300px and reads as a ring around its middle.
  - The welcome note no longer sits inside the reserved middle, so a brand-new wall opens with the capture field clear.

## 0.4.0

### Minor Changes

- Make the middle of the wall the point, and give the canvas the whole window.
  
  The wall was a board you scrolled around with a toolbar above it. It is now a
  composition with a centre: everything is framed around the middle, and the middle
  is where you write.
  
  - **Tidy leaves a hole in the middle.** The phyllotaxis packing now reserves a
    clear disc (`CENTRE_RADIUS`) at the world origin for the centrepiece, measured
    to each card's nearest **edge** rather than its centre — measuring from the
    centre let a wide card reach over the capture field by half its own width. The
    re-centring shift is applied only when it preserves that reserve, because an
    unconditional shift pushed cards back into the middle.
  - **The middle is the entry point.** The wall's centre holds a time-aware
    greeting, a running tally and an always-available quick-capture field: type a
    line, press Enter, and it becomes a note without opening the form. It is a
    screen-space overlay, not part of the transformed world, so it stays put while
    the wall pans and zooms.
  - **The canvas fills the window.** The title row and the toolbar row are gone.
    Every control — search, filters, view, sort, zoom, tidy, new — lives in one
    floating dock along the bottom, kept to a single row so it never eats the wall
    it floats above.
  - **Auto-framing measures instead of estimating.** The camera now reads the
    rendered card boxes from the DOM, so framing is exact instead of off by
    whatever the layout data guessed wrong. It is capped at 100% and floored at
    50%: a wall that cannot fit legibly is centred and readable, not crammed into
    unreadable confetti. Tidy re-frames one animation frame after its reconcile,
    so it frames the wall it actually produced.
  - **Cards render at the height the Host estimated.** The packer's collision
    geometry is only true if the rendered box is the box it checked; canvas cards
    now carry that height inline, which removes the residual overlap a code block's
    padding could cause.
  - **Zoom and reset are exact.** Reset no longer sets 100% before fitting, so the
    readout and the transform never disagree.
  
  Verified in the real DSH Web UI: 36/36 assertions, including a centred
  centrepiece that survives panning, a 14-note wall tidying to a centred ring with
  zero overlaps, and quick capture creating a note from the middle of the wall.

## 0.3.0

### Minor Changes

- Give the wall a centre, and make the canvas feel direct.
  
  The wall used to be laid out from a top-left corner and viewed through a scroll
  container, which is why it opened on empty paper and why the first drag of a
  session moved the whole wall.
  
  - **The wall is a disc around the origin.** "Tidy" now packs a phyllotaxis
    (sunflower) spiral centred on the world origin, with a real collision check
    against every card already placed instead of an estimated shelf. The result is
    deterministic, roughly square at every size (12 / 60 / 300 cards all come out
    within 0.7–1.4 aspect ratio), and cannot overlap even when every card sits at
    its height cap. The finished disc is re-centred on its own centre of mass, so
    the composition is balanced rather than merely origin-anchored.
  - **The camera opens on that middle.** Opening the wall, pressing reset, and
    tidying all frame the wall's centre of mass and pick the zoom that fits the
    whole wall in view (capped at 100%, never below the readable minimum).
  - **The camera is a transform, not a scroll container.** The canvas clips and one
    wrapper carries `translate3d(pan) scale(zoom)`, written imperatively. Panning
    and zooming cost zero React renders and zero layout, and dragging a card can no
    longer move the wall under it — which is exactly what the old padded scroll
    surface did when a card crossed its bounds.
  - **Panning and anchored zoom.** Drag empty paper to pan, scroll to pan, and
    `⌘/Ctrl + wheel` zooms around the pointer: the world point under the cursor
    stays under the cursor (verified to under 2px in the real browser).
  - **The drop is optimistic.** On release the card is written to its final world
    position on the node and in the note list before the Host round-trip, so it no
    longer snaps back to where it started while the write is in flight.
  - **Fewer renders per interaction.** Cards are memoized and note objects are
    reconciled by identity, so a mutation re-renders one card instead of the whole
    wall; the full-size wrapper element per note is gone and the card carries its
    own id.
  - **Clamping follows the width preset**, so a long body ends on a whole line
    instead of being cut mid-glyph by the card's max-height.
  
  Verified in the real DSH Web UI: 31/31 assertions, including a 14-note wall that
  tidies into a centred disc (zero overlaps, aspect ratio 0.94) and is framed at
  54% by the camera.

## 0.2.2

### Patch Changes

- Publish through the reviewed OIDC release workflow.
  
  0.2.1 was bootstrapped by a manual `npm publish`, which created the package so a
  Trusted Publisher could be attached to it. This release is the first one to go
  out through `release.yml` with npm Trusted Publishing, so it carries real
  provenance instead of a bare publish by a maintainer account.
  
  No runtime change: the canvas, the Markdown renderer and the drag behaviour are
  byte-identical to 0.2.1.

## 0.2.1

### Patch Changes

- Make dragging feel direct instead of laggy.
  
  - The canvas card no longer transitions `transform`. Every pointer move writes a
    new transform, and an active transition turned each write into an animation
    target, so the card trailed the pointer by ~160ms and read as rubber-banding.
    Only the drop shadow animates now.
  - The drag flag is a `data-dragging` attribute on the card instead of React
    state, so pressing and releasing no longer re-renders the whole wall.
  - Pointer moves are coalesced into one transform write per animation frame, so a
    high-rate trackpad cannot queue more writes than there are paints.
  - The pointer loop is registered once for the page instead of being torn down and
    re-added on every press and release (and re-registered whenever the note list
    changed mid-drag).
  - The dragged card keeps its rotation and width throughout; the drag no longer
    flattens the tilt and snaps it back on drop.
  - The hover lift now applies only in the grid view. On the canvas it overwrote
    the drag transform, so the card jumped a couple of pixels whenever the pointer
    crossed it.

## 0.2.0

### Minor Changes

- Turn the wall into a free canvas and render Markdown bodies.
  
  - Notes now own a canvas placement (`layout`: x, y, rotation, width preset)
    persisted by the Host, so dragging a card survives a restart and a second
    window shows the same arrangement. A note created before the canvas existed
    carries `layout: null` and gets a stable derived preview position instead of
    a broken or stacked wall.
  - Drag any card to place it; a drag deliberately does not bump `updatedAt`, so
    tidying the board never reshuffles a "by updated" sort.
  - New deterministic "Tidy" pass (`arrange`) repacks the wall with shelf
    packing: the same wall always yields the same arrangement, and a second tidy
    writes nothing.
  - Three card width presets (small/medium/large) and canvas zoom (0.4x-2x) via a
    floating control and ctrl/cmd + wheel.
  - Three view modes: canvas, responsive grid and a dense list index.
  - Note bodies render Markdown: headings, paragraphs, bold/italic/strike,
    inline code, fenced code, ordered and unordered lists, `- [ ]` checkboxes,
    quotes, rules, pipe tables and http(s)/mailto links. Rendering is done with a
    small in-package renderer that emits React elements, never HTML strings, and
    only http(s)/mailto targets become live links.
  - The `sticky_wall` model tool gains `arrange` and optional `x`/`y` on create.
  - Migrate to the DSH 0.2.2 display contract: `meta.detail` points at
    `docs/DETAIL*.md`, which carries one preview banner, so the plugin detail
    page no longer falls back to the full README. README keeps the long-form
    documentation.
  - Re-declare the toolchain for the mounted DSH 0.2.2-rc.1 line
    (`engines.dsh >=0.2.2-rc.1 <0.3.0`, cordis `~4.1.0`, schemastery `~3.19.0`).

## 0.1.2

### Patch Changes

- Redesign the wall's visual language: masonry layout so short notes stop
  leaving dead space, a derived accent palette with tinted shadows, real tag
  pills and status badges, a paper dot grid, and quieter chip-style controls.

## 0.1.1

### Patch Changes

- Move the note actions onto their own compact top row, so a long title keeps
  the full card width instead of wrapping early, and shrink the four controls.

## 0.1.0

### Minor Changes

- Ship the sticky wall: a left-sidebar entry and a main panel backed by the DSH
  storage domain, with quick capture, pin/archive, search and sort, bilingual
  copy, and an optional model-facing `sticky_wall` tool.
