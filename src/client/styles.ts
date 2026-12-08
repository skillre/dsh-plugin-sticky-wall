/**
 * Wall styles.
 *
 * Every surface uses only `--dsw-alias-*` theme tokens so the page follows the
 * light and dark themes; the note pastels are literal hex because they are the
 * plugin's own product color, and each note keeps a readable ink color per
 * theme. Classes are plugin-prefixed (`skw-`) and the sheet ships inside a
 * `<style>` element React removes on unmount, so the plugin's CSS never leaks
 * into product DOM.
 */

export const WALL_CSS = `
.skw-page {
  position: relative; height: 100%; display: flex; flex-direction: column;
  background-color: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px;
  overflow: hidden; -webkit-font-smoothing: antialiased;
}
.skw-page *, .skw-page *::before, .skw-page *::after { box-sizing: border-box; }
.skw-page button { font: inherit; }
.skw-btn { height: 28px; padding: 0 10px; display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 7px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); cursor: pointer; white-space: nowrap; }
.skw-btn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.skw-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skw-btn[disabled] { opacity: .5; cursor: default; }
.skw-btn-primary { background: var(--dsw-alias-brand-primary); border-color: transparent; color: var(--dsw-alias-label-primary-foreground); font-weight: 500; }
.skw-btn-primary:hover { background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary-foreground); filter: brightness(1.06); }
.skw-btn-quiet { border-color: transparent; background: transparent; }
.skw-btn-danger { color: var(--dsw-alias-state-error-primary); border-color: transparent; background: transparent; }
.skw-btn-danger:hover { background: var(--dsw-alias-state-error-secondary); color: var(--dsw-alias-label-primary-foreground); }

.skw-dock .skw-search-wrap { position: relative; flex: 0 1 190px; min-width: 96px; display: flex; align-items: center; }
.skw-search-icon { position: absolute; left: 9px; display: flex; color: var(--dsw-alias-label-tertiary); pointer-events: none; }
.skw-search { width: 100%; height: 30px; padding: 0 10px 0 29px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); transition: border-color .12s ease, box-shadow .12s ease; }
.skw-search::placeholder { color: var(--dsw-alias-label-tertiary); }
.skw-search:focus-visible { outline: none; border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent); }
/* Chips: one row of quiet pills, the active one filled. No boxed segments, so
   filters, sorting and the archive toggle stop reading as three boxes. */
.skw-seg { display: inline-flex; gap: 4px; }
.skw-seg button { height: 28px; padding: 0 9px; border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; font-size: 12.5px; transition: background .12s ease, color .12s ease; }
.skw-seg button:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.skw-seg button[data-on="true"] { background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-base); font-weight: 550; }
.skw-seg button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skw-count { font-size: 11.5px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; white-space: nowrap; padding: 0 4px; }

.skw-body { flex: 1 1 auto; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 18px 22px 118px; }
.skw-body[data-view="canvas"] { padding: 0; overflow: hidden; position: relative; }
/* The grid and the list are scrolled under the floating dock, so their bottom
   padding clears it instead of hiding the last row behind it. */
.skw-list-empty { margin: 40px auto; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 13px; }
/* Masonry-style columns, not a row grid: cards keep their natural height and
   short notes no longer sit in a tall row with dead space underneath. */
.skw-grid { column-count: 5; column-gap: 14px; }
@media (max-width: 1500px) { .skw-grid { column-count: 4; } }
@media (max-width: 1180px) { .skw-grid { column-count: 3; } }
@media (max-width: 860px)  { .skw-grid { column-count: 2; } }
@media (max-width: 560px)  { .skw-grid { column-count: 1; } }

/* The free canvas.
   One clipping viewport holding one transformed world. The camera is
   translate3d(pan) scale(zoom) on .skw-world, written imperatively, so a pan or
   a zoom never re-renders React and never triggers layout. Cards keep left/top
   in world coordinates and a rotate(); the drag is the only thing that writes
   their transform, and it is removed on drop. */
.skw-canvas {
  position: relative; width: 100%; height: 100%; overflow: hidden;
  /* The dot grid lives on the viewport and is shifted/scaled with the camera, so
     the paper moves under the cards instead of staying a screen texture. */
  background-image: radial-gradient(circle at 1px 1px, var(--dsw-alias-border-l1) 1px, transparent 0);
  background-size: 22px 22px;
  cursor: grab; touch-action: none;
  user-select: none; -webkit-user-select: none;
}
.skw-canvas[data-panning="true"] { cursor: grabbing; }
.skw-canvas[data-panning="true"] .skw-note { cursor: grabbing; }
.skw-world {
  position: absolute; left: 0; top: 0; width: 0; height: 0;
  transform-origin: 0 0;
  /* The world wrapper is a zero-sized origin marker; cards position themselves
     from it. Promoting it once keeps pan/zoom on the compositor. */
  will-change: transform;
}

/* The association layer.
   One SVG inside the transformed world, drawn UNDER the cards so a curve
   disappears under the paper it touches. Geometry comes from
   src/client/edges.ts; everything here only decides how a thread looks.

   Stroke widths, dot radii and label sizes are written inline as
   screenPixels / zoom because the ancestor transform scales the whole layer:
   without that division a 1.6px thread would be 0.56px at the 35% framing floor. */
.skw-links {
  position: absolute; pointer-events: none; overflow: visible;
  transition: opacity .18s ease;
}
.skw-link-line {
  fill: none;
  stroke: color-mix(in srgb, var(--dsw-alias-label-tertiary) 70%, transparent);
  stroke-linecap: round;
  opacity: .5;
  transition: opacity .15s ease, stroke .15s ease;
}
.skw-link-dot { fill: var(--dsw-alias-label-tertiary); opacity: .45; }
/* The visible thread is 1.6px; the invisible one is 14px so it can be clicked.
   The root SVG is pointer-events:none and this path re-enables itself. */
.skw-link-hit { fill: none; stroke: transparent; pointer-events: stroke; cursor: pointer; }
.skw-link-hit:focus-visible { outline: none; }
.skw-link-hit:focus-visible ~ .skw-link-line { opacity: 1; stroke: var(--dsw-alias-brand-primary); }
.skw-link-label {
  fill: var(--dsw-alias-label-secondary);
  paint-order: stroke;
  stroke: var(--dsw-alias-bg-base);
  font-weight: 600;
  user-select: none; -webkit-user-select: none;
  pointer-events: none;
}
/* Density fallback for a busy graph: the threads stay visible but recede, and
   only the selected edge comes forward. */
.skw-links[data-density="dense"] .skw-link-line { opacity: .25; }
.skw-links[data-density="dense"] .skw-link-dot { opacity: .25; }
.skw-link[data-focus="true"] .skw-link-line { opacity: 1; stroke: var(--dsw-alias-brand-primary); }
.skw-link[data-focus="true"] .skw-link-dot { fill: var(--dsw-alias-brand-primary); opacity: 1; }
.skw-link[data-tone="related"] .skw-link-line {
  opacity: .95;
  stroke: color-mix(in srgb, var(--dsw-alias-brand-primary) 65%, var(--dsw-alias-label-tertiary));
}
.skw-link[data-tone="related"] .skw-link-dot { fill: var(--dsw-alias-brand-primary); opacity: .9; }
.skw-link[data-tone="dim"] .skw-link-line { opacity: .1; }
.skw-link[data-tone="dim"] .skw-link-dot { opacity: .1; }
/* A newly created edge draws in by fading its group in; existing edges never
   remount, so selecting or reloading does not replay it. */
@keyframes skw-link-in { from { opacity: 0; } }
.skw-link { animation: skw-link-in .18s ease-out; }
/* While a card is dragged its curve geometry is stale; fade the whole layer
   rather than letting a thread snap. */
.skw-world[data-links-faded="true"] .skw-links { opacity: .08; }
/* A soft halo at the wall's middle. Decorative only: it marks where the camera
   opens, and it is drawn under the cards so it never intercepts a pointer. */
.skw-origin-glow {
  position: absolute; width: 620px; height: 620px; margin: -310px 0 0 -310px;
  border-radius: 50%; pointer-events: none;
  background: radial-gradient(circle, color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, transparent) 0%, transparent 68%);
}
/* The canvas card.
   Performance note: transform must NEVER be transitioned here. The drag writes
   a new transform on every animation frame, and an active transition makes each
   write an animation target — the browser then interpolates toward it, so the
   card visibly lags the pointer by ~160ms and reads as sticky. Only the shadow
   and the drop shadow animate. */
.skw-canvas .skw-note {
  position: absolute; margin: 0; pointer-events: auto;
  cursor: grab; touch-action: none;
  /* One layer per card, promoted once. Toggling will-change on drag would
     itself cost a style recalculation on the press. */
  will-change: transform;
  transition: box-shadow .18s ease;
  /* The Host's tidy pass estimates card heights from text columns, so the
     rendered box has to honour the same budget: without a cap a long note grows
     past its estimate and the packing underneath it overlaps. The value mirrors
     MAX_CARD_HEIGHT in src/layout.ts. */
  overflow: hidden;
}
/* The card's height is written inline from the Host's own estimate, so the
   rendered box IS the box the packer collision-checked. These are only the
   fallback for a card rendered without that inline height. */
.skw-canvas .skw-note[data-width="sm"] { max-height: 236px; }
.skw-canvas .skw-note[data-width="md"] { max-height: 288px; }
.skw-canvas .skw-note[data-width="lg"] { max-height: 336px; }
/* With a fixed height the body must absorb the remainder and clip, rather than
   pushing the footer out of the card. */
.skw-canvas .skw-note .skw-note-body { min-height: 0; overflow: hidden; }
/* While dragging: no hover lift, no text selection, a lifted shadow, and no
   pointer events on the card's own children so the drag cannot be interrupted
   by a child capturing the pointer. Containment keeps the lifted card's paint
   out of the rest of the wall. */
.skw-canvas .skw-note[data-dragging="true"] {
  cursor: grabbing; z-index: 20;
  box-shadow: 0 6px 14px var(--dsw-alias-bg-mask-2), 0 34px 60px -16px var(--skw-note-glow);
  user-select: none; -webkit-user-select: none;
  contain: layout paint;
}
.skw-canvas .skw-note[data-dragging="true"] * { pointer-events: none; }
/* Arrival.
   A freshly created card has to be findable: it pops in and holds a ring for a
   beat, so "did my capture actually work" is answered by the wall itself instead
   of by counting cards. The animation is a scale on the card's own transform —
   the same property the drag writes — so it must not be transitioned and must
   return to exactly the stored rotation. */
@keyframes skw-arrive {
  /* No overshoot past 1.
     A 4.5% bounce looked nice but it inflated the card's PAINTED box, and a card
     packed exactly on the reserve's edge then overlapped the capture field for
     ~200ms — a real, if brief, defect that also made the overlap assertion
     intermittent. Growing from .86 to exactly 1 keeps the pop and never exceeds
     the footprint the packer collision-checked. */
  0%   { opacity: 0; scale: .86; }
  60%  { opacity: 1; scale: .985; }
  100% { opacity: 1; scale: 1; }
}
@keyframes skw-arrive-ring {
  0%   { box-shadow: 0 0 0 0 color-mix(in srgb, var(--skw-note-accent) 70%, transparent), 0 6px 18px -6px var(--skw-note-glow); }
  70%  { box-shadow: 0 0 0 9px color-mix(in srgb, var(--skw-note-accent) 0%, transparent), 0 6px 18px -6px var(--skw-note-glow); }
  100% { box-shadow: 0 1px 2px var(--dsw-alias-bg-mask-2), 0 6px 16px -8px var(--skw-note-glow); }
}
.skw-canvas .skw-note[data-arrived="true"] {
  z-index: 18;
  animation: skw-arrive .42s cubic-bezier(.2, .9, .25, 1) both, skw-arrive-ring .9s ease-out both;
  /* The ring needs room to draw outside the card's box. */
  overflow: visible;
}
@media (prefers-reduced-motion: reduce) {
  .skw-canvas .skw-note[data-arrived="true"] { animation: skw-arrive-ring .9s ease-out both; }
}

/* The hover lift belongs to the grid view only. On the canvas the card already
   has a stored position, and a translateY(-2px) here would fight the drag's
   own transform (the two rules would overwrite each other). */
.skw-canvas .skw-note:hover { box-shadow: 0 2px 4px var(--dsw-alias-bg-mask-2), 0 14px 28px -10px var(--skw-note-glow); }

/* Dense one-line-per-note index. */
.skw-list { display: flex; flex-direction: column; gap: 2px; }
.skw-row {
  display: flex; align-items: center; gap: 9px; width: 100%; min-height: 34px;
  padding: 4px 10px; border: 0; border-radius: 8px; background: transparent;
  color: var(--dsw-alias-label-primary); cursor: pointer; text-align: left;
}
.skw-row:hover { background: var(--dsw-alias-bg-layer-2); }
.skw-row:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skw-row[data-archived="true"] { opacity: .6; }
.skw-row .skw-spacer { flex: 1; }
.skw-row-link { font-size: 11px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; font-variant-numeric: tabular-nums; }
.skw-row-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--skw-note-accent, var(--dsw-alias-brand-primary)); }
.skw-row-title { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 52%; }
.skw-row-tags { font-size: 11px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 34%; }
.skw-row-badge { color: var(--dsw-alias-brand-primary); font-size: 11px; }
.skw-row-time { font-size: 11px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.skw-row[data-color="yellow"]  { --skw-note-accent: #e0b53a; }
.skw-row[data-color="pink"]    { --skw-note-accent: #e78aa8; }
.skw-row[data-color="green"]   { --skw-note-accent: #55b874; }
.skw-row[data-color="blue"]    { --skw-note-accent: #5b9de0; }
.skw-row[data-color="purple"]  { --skw-note-accent: #9b81e0; }
.skw-row[data-color="orange"]  { --skw-note-accent: #e79a4e; }

/* The floating dock.
   One quiet strip across the bottom of the canvas. The wall gets the whole
   window, and the controls sit where the pointer already is after a drag.
   Design rules that came out of the "buttons overflow the background" report:
   - it is a SINGLE row that never wraps and never grows past the page;
   - groups are separated by hairlines instead of boxes, so it reads as one bar;
   - anything that is a mode rather than a frequent click moves into the menu, so
     the strip stays short at every window width. */
.skw-dock {
  position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); z-index: 14;
  max-width: calc(100% - 28px); box-sizing: border-box;
  display: flex; align-items: center; gap: 6px;
  padding: 5px 6px 5px 6px; border-radius: 15px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 92%, transparent);
  backdrop-filter: blur(16px) saturate(1.4); -webkit-backdrop-filter: blur(16px) saturate(1.4);
  box-shadow: 0 10px 30px -8px var(--dsw-alias-bg-mask-2), 0 1px 0 color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent) inset;
  flex-wrap: nowrap; justify-content: center; white-space: nowrap;
}
/* A hairline between groups. Softer than a border on every group, which made the
   dock look like three boxes glued together. */
.skw-dock-divider { width: 1px; height: 18px; flex: none; background: var(--dsw-alias-border-l1); }
.skw-dock .skw-search-wrap { position: relative; flex: 0 1 168px; min-width: 84px; display: flex; align-items: center; }
.skw-search-icon { position: absolute; left: 8px; display: flex; color: var(--dsw-alias-label-tertiary); pointer-events: none; }
.skw-search {
  width: 100%; height: 28px; padding: 0 8px 0 26px; border: 1px solid transparent; border-radius: 9px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-size: 12.5px;
  transition: border-color .12s ease, background .12s ease;
}
.skw-search::placeholder { color: var(--dsw-alias-label-tertiary); }
.skw-search:focus-visible { outline: none; border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-1); }
/* Chips: one row of quiet pills, the active one filled. */
.skw-seg { display: inline-flex; gap: 2px; flex: none; }
.skw-seg button {
  height: 28px; min-width: 28px; padding: 0 8px; border: 0; border-radius: 8px;
  background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;
  font-size: 12px; line-height: 1; display: inline-flex; align-items: center; justify-content: center;
  transition: background .12s ease, color .12s ease;
}
.skw-seg button:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.skw-seg button[data-on="true"] { background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-base); font-weight: 550; }
.skw-seg button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skw-seg-icons button { width: 30px; padding: 0; }
.skw-count {
  font-size: 11px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums;
  white-space: nowrap; padding: 0 2px;
}
.skw-dock-zoom { display: flex; align-items: center; gap: 0; flex: none; }
.skw-camera-btn {
  width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center;
  border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary);
  cursor: pointer; font-size: 14px; line-height: 1;
}
.skw-camera-btn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.skw-camera-btn[data-on="true"] { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.skw-camera-btn[disabled] { opacity: .38; cursor: default; background: transparent; }
.skw-camera-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
/* The zoom readout is also the reset button: the number is the most obvious
   place to click when the view is wrong, and a separate ⌖ icon was one more
   glyph in a row that had too many. */
.skw-camera-value {
  min-width: 40px; height: 28px; padding: 0 4px; border: 0; border-radius: 8px; background: transparent;
  text-align: center; font-size: 11px; color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums; cursor: pointer;
}
.skw-camera-value:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.skw-camera-value:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
/* The one filled control: creating a note is the primary action. */
.skw-dock-new {
  width: 30px; height: 30px; flex: none; display: inline-flex; align-items: center; justify-content: center;
  border: 0; border-radius: 50%; background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-label-primary-foreground); cursor: pointer;
  font-size: 18px; line-height: 1; font-weight: 400; padding: 0 0 2px;
  transition: transform .12s ease, filter .12s ease;
}
.skw-dock-new:hover { filter: brightness(1.08); transform: scale(1.06); }
.skw-dock-new:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.skw-dock-new[disabled] { opacity: .5; cursor: default; transform: none; }

/* The dock's overflow menu.
   Opens upward out of the dock, because the dock sits on the bottom edge. */
.skw-menu-wrap { position: relative; flex: none; display: flex; }
.skw-menu {
  position: absolute; bottom: calc(100% + 8px); right: 0; z-index: 20;
  min-width: 172px; padding: 5px;
  display: flex; flex-direction: column; gap: 1px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 11px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 14px 34px -10px var(--dsw-alias-bg-mask-3), 0 1px 0 color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent) inset;
}
.skw-menu-label { padding: 4px 8px 2px; font-size: 10.5px; letter-spacing: .4px; text-transform: uppercase; color: var(--dsw-alias-label-tertiary); }
.skw-menu button {
  display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px;
  border: 0; border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary);
  cursor: pointer; font-size: 12.5px; text-align: left; white-space: nowrap;
}
.skw-menu button:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.skw-menu button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -1px; }
.skw-menu button[data-on="true"] { color: var(--dsw-alias-label-primary); font-weight: 550; }
.skw-menu button[disabled] { opacity: .45; cursor: default; }
.skw-menu-tick { width: 12px; flex: none; color: var(--dsw-alias-brand-primary); font-size: 11px; }
.skw-menu-rule { height: 1px; margin: 4px 6px; background: var(--dsw-alias-border-l1); }
.skw-menu-danger { color: var(--dsw-alias-state-error-primary) !important; }
.skw-menu-danger:hover { background: var(--dsw-alias-state-error-secondary) !important; color: var(--dsw-alias-label-primary-foreground) !important; }

/* The wall's centrepiece: greeting, tally and quick capture.
   Screen space, not world space, so it stays put when the wall pans or zooms.
   The wrapper ignores the pointer (the paper behind it stays draggable) and only
   the field itself takes input. */
.skw-centre {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  width: min(560px, calc(100% - 48px)); z-index: 10;
  display: flex; flex-direction: column; align-items: center; gap: 8px;
  pointer-events: none; text-align: center;
  /* A soft plate under the block.
     The reserve keeps cards out of a rectangle, but a card can still sit just
     outside its edge, and bare paper behind a floating capture field made the
     field look like it was hovering over text. The plate is a feathered radial
     wash rather than a solid panel, so the wall still reads as one surface. */
  padding: 22px 26px 26px;
}
.skw-centre::before {
  content: ""; position: absolute; inset: -28px -40px; z-index: -1; pointer-events: none;
  border-radius: 50%;
  background: radial-gradient(ellipse at center,
    color-mix(in srgb, var(--dsw-alias-bg-base) 96%, transparent) 0%,
    color-mix(in srgb, var(--dsw-alias-bg-base) 88%, transparent) 46%,
    color-mix(in srgb, var(--dsw-alias-bg-base) 0%, transparent) 72%);
}
.skw-centre-hello {
  margin: 0; font-size: 21px; line-height: 30px; font-weight: 650; letter-spacing: -.3px;
  color: var(--dsw-alias-label-primary);
}
.skw-centre-tally {
  margin: 0 0 6px; font-size: 12.5px; line-height: 19px; color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums;
}
.skw-capture {
  pointer-events: auto; width: 100%; display: flex; align-items: center; gap: 8px;
  padding: 8px 8px 8px 14px; border-radius: 14px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 92%, transparent);
  backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
  box-shadow: 0 8px 24px var(--dsw-alias-bg-mask-2);
  transition: border-color .14s ease, box-shadow .14s ease;
}
.skw-capture:focus-within {
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, var(--dsw-alias-border-l2));
  box-shadow: 0 8px 24px var(--dsw-alias-bg-mask-2), 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent);
}
.skw-capture-icon { flex: none; color: var(--dsw-alias-label-tertiary); font-size: 13px; line-height: 1; }
.skw-capture-input {
  flex: 1; min-width: 0; height: 26px; border: 0; background: transparent;
  color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 26px;
}
.skw-capture-input:focus-visible { outline: none; }
.skw-capture-input::placeholder { color: var(--dsw-alias-label-tertiary); }
.skw-capture-go {
  width: 30px; height: 30px; flex: none; display: inline-flex; align-items: center; justify-content: center;
  border: 0; border-radius: 9px; background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-label-primary-foreground); cursor: pointer; font-size: 13px; line-height: 1;
}
.skw-capture-go[disabled] { opacity: .35; cursor: default; }
.skw-capture-go:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }

.skw-empty { margin: 64px auto 0; max-width: 380px; text-align: center; color: var(--dsw-alias-label-secondary); }
.skw-empty p { margin: 0 0 14px; font-size: 13px; }
.skw-empty-icon { font-size: 30px; line-height: 1; display: block; margin-bottom: 12px; opacity: .65; }

.skw-note {
  position: relative; display: flex; flex-direction: column; gap: 4px;
  /* Natural height, no min-height: an empty-ish note stays a small card. */
  padding: 9px 12px 11px;
  border-radius: 12px;
  border: 1px solid var(--skw-note-edge);
  background: var(--skw-note-bg);
  color: var(--skw-note-ink);
  /* A soft tinted drop shadow picks up the note's own color, which is what
     makes the wall read as paper rather than as flat rectangles. */
  box-shadow: 0 1px 2px var(--dsw-alias-bg-mask-2), 0 6px 16px -8px var(--skw-note-glow);
  cursor: default;
  transition: box-shadow .18s ease, transform .18s ease, opacity .18s ease, filter .18s ease;
  break-inside: avoid; -webkit-column-break-inside: avoid;
  margin: 0 0 14px;
}
.skw-note:hover { box-shadow: 0 2px 4px var(--dsw-alias-bg-mask-2), 0 14px 28px -10px var(--skw-note-glow); }
/* The lift is a grid-view affordance; on the canvas the card's transform is
   owned by its placement and the drag, so it must not be overridden here. */
.skw-grid .skw-note:hover { transform: translateY(-2px); }
.skw-note:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.skw-note[data-archived="true"] { opacity: .68; }
/* Pinned notes get a colored left rail instead of just a heavier shadow, so
   "pinned" is legible at a glance across the wall. */
.skw-note[data-pinned="true"]::before { content: ""; position: absolute; left: 0; top: 12px; bottom: 12px; width: 3px; border-radius: 0 3px 3px 0; background: var(--skw-note-accent); }
/* Selection on the canvas: a ring for the selected card, a quieter ring for its
   one-hop neighbours, and a wash-out for everything else. The outlines sit
   outside the rounded border, so they never cover the note's own text. */
.skw-canvas .skw-note[data-tone="related"] {
  outline: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, transparent);
  outline-offset: 2px;
}
.skw-canvas .skw-note[data-tone="focus"] {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.skw-canvas .skw-note[data-tone="dim"] {
  opacity: .3;
  filter: saturate(.6);
}
/* Two rows: the action bar owns the top-right line, the title owns a full-width
   line below it. Keeping them separate means a long title wraps only on its own
   width, and the action bar reserves its height so hover never reflows text. */
.skw-note-bar { display: flex; align-items: center; gap: 6px; min-height: 17px; margin: -3px -4px -5px 0; }
.skw-note-bar .skw-spacer { flex: 1; }
/* A small color dot marks the note's palette at a glance; the action buttons
   sit beside it on the same top row. */
.skw-note-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--skw-note-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--skw-note-accent) 16%, transparent); }
.skw-note-head { display: flex; align-items: flex-start; gap: 6px; }
.skw-note-title { font-size: 13px; line-height: 19px; font-weight: 650; letter-spacing: -.1px; overflow-wrap: anywhere; }
.skw-note-body { margin: 0; overflow-wrap: anywhere; font-size: 13px; line-height: 20px; flex: 1; color: var(--skw-note-ink); opacity: .92; }
/* Clamp the rendered Markdown block, not a plain string: display:-webkit-box
   on the wrapper clips every child, so a long note stays a card and not a page. */
.skw-note-body.is-clamped { display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; -webkit-line-clamp: 12; }
/* Clamp per width preset so the body ends on a whole line instead of being cut
   mid-glyph by the card's own max-height. The numbers are what fits under the
   budget once the action bar, title, tags and footer have taken their share. */
.skw-note[data-width="sm"] .skw-note-body.is-clamped { -webkit-line-clamp: 5; }
.skw-note[data-width="md"] .skw-note-body.is-clamped { -webkit-line-clamp: 8; }
.skw-note[data-width="lg"] .skw-note-body.is-clamped { -webkit-line-clamp: 11; }
.skw-note-tags { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 1px; }
/* Tags read as real labels: a tinted pill with the note's accent, not a grey
   block. */
.skw-tag { padding: 0 7px; height: 19px; line-height: 19px; border-radius: 999px; font-size: 11px; font-weight: 500; letter-spacing: .1px; background: color-mix(in srgb, var(--skw-note-accent) 22%, transparent); color: var(--skw-note-ink); }
.skw-note-links { font-size: 10.5px; line-height: 14px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; font-variant-numeric: tabular-nums; }
.skw-note-foot { display: flex; align-items: center; gap: 5px; font-size: 11px; line-height: 16px; color: var(--skw-note-ink); opacity: .58; margin-top: 2px; }
.skw-note-foot .skw-spacer { flex: 1; }
.skw-note-badge { display: inline-flex; align-items: center; gap: 3px; padding: 0 6px; height: 17px; border-radius: 999px; background: color-mix(in srgb, var(--skw-note-accent) 26%, transparent); font-weight: 550; opacity: 1; }
/* A note whose frontmatter could not be read stays visible with defaults, so the
   card has to WARN. The app's own error colour makes it read as a fault rather
   than as another decorative badge. */
.skw-note-badge[data-warn="true"] { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 20%, transparent); color: var(--skw-note-ink); font-weight: 600; }
/* In-flow, never absolute: the buttons can no longer sit on top of the text.
   They fade in on hover/focus for calm cards, and stay visible where hover is
   not a thing (touch/coarse pointers) so the actions remain reachable. */
.skw-note-tools { display: flex; flex: none; gap: 1px; opacity: 0; transition: opacity .12s ease; }
.skw-note:hover .skw-note-tools, .skw-note:focus-within .skw-note-tools { opacity: 1; }
@media (hover: none) { .skw-note-tools { opacity: 1; } }
/* Compact controls: 18px, so four of them take a small corner of the bar and
   never squeeze the title row. */
.skw-icon-btn { width: 19px; height: 19px; display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--skw-note-ink); opacity: .55; cursor: pointer; font-size: 11px; line-height: 1; transition: background .12s ease, opacity .12s ease; }
.skw-icon-btn:hover { opacity: 1; background: color-mix(in srgb, var(--skw-note-ink) 14%, transparent); }
.skw-icon-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; opacity: 1; }
.skw-icon-btn[data-on="true"] { opacity: 1; color: var(--skw-note-accent-ink); }
.skw-pin { flex: none; font-size: 11px; line-height: 1; }

/* Rendered Markdown.
   Sized in em so it follows the card's own font size at every width preset,
   and kept quiet: headings are one step up, not a document outline. The ONE
   concession is the heading indent below — with six levels and a card-sized
   type scale, indentation is the only cue that survives.

   The palette is a MIDDLE LAYER declared on .skw-md itself, because that one
   element is rendered on two surfaces: inside a note card, and inside the
   composer's neutral preview pane, which is NOT a .skw-note. A note's own
   --skw-note-* variables exist only on .skw-note, so a .skw-md-* rule that read
   them directly resolved to nothing in the preview pane — and every color-mix()
   built on that empty variable was an invalid declaration there, which is why
   the preview lost its code chip, quote rail, rule and table borders. Routing
   every rule through --skw-md-* fixes that at the source.

   The defaults are the shell's own label/brand tokens, so a .skw-md on a neutral
   surface is readable with no extra rule. A note card re-points the layer at its
   own palette below. The fallback inside each var() is the last resort for a
   .skw-md rendered outside the sheet entirely. */
.skw-md {
  font-size: inherit; line-height: inherit;
  --skw-md-ink: var(--dsw-alias-label-primary);
  --skw-md-accent: var(--dsw-alias-brand-primary);
  --skw-md-accent-ink: var(--dsw-alias-brand-primary);
}
/* A note card re-points the middle layer at its own palette, so a card's
   Markdown keeps exactly the colors it had when the rules read --skw-note-*
   directly. This MUST be a descendant rule and not a line inside the twelve
   .skw-note[data-color] palette rules: a custom property declared on .skw-md
   beats an inherited value from its ancestor, so a note-level
   --skw-md-ink: var(--skw-note-ink) would be shadowed by the default above and
   change nothing. This selector's specificity is what wins.
   Dark mode needs no extra rule: the palette rules already restate --skw-note-*
   under body[data-ds-dark-theme], and this mapping inherits. */
.skw-note .skw-md {
  --skw-md-ink: var(--skw-note-ink);
  --skw-md-accent: var(--skw-note-accent);
  --skw-md-accent-ink: var(--skw-note-accent-ink);
}
.skw-md[data-compact="true"] > *:first-child { margin-top: 0; }
.skw-md[data-compact="true"] > *:last-child { margin-bottom: 0; }
.skw-md .skw-md-p { margin: 0 0 .5em; }
.skw-md .skw-md-p:last-child { margin-bottom: 0; }
/* Space ABOVE a heading is what separates one section from the block before it,
   and it grows with the level so depth reads vertically as well as by indent.
   Space BELOW stays small on purpose: a heading belongs to the content it
   introduces, so it sits closer to its first paragraph than to the section
   above. Measured on a 13px card body: 14.6/4.4px at level 1 down to 8.1/3.9px
   at level 6, against 6.5/4.5px for every level before this change. */
.skw-md .skw-md-heading { margin: .55em 0 .3em; font-weight: 650; line-height: 1.4; letter-spacing: -.1px; }
.skw-md .skw-md-heading[data-level="1"] { margin-top: 1em; }
.skw-md .skw-md-heading[data-level="2"] { margin-top: .88em; }
.skw-md .skw-md-heading[data-level="3"] { margin-top: .8em; }
.skw-md .skw-md-heading[data-level="4"] { margin-top: .72em; }
.skw-md .skw-md-heading[data-level="5"] { margin-top: .66em; }
.skw-md .skw-md-heading[data-level="6"] { margin-top: .62em; }
/* Only the outline's FIRST heading sits flush with the card's top edge.
   The previous rule was a bare ".skw-md .skw-md-heading:first-child" reset, and
   it stopped working when the outline grouped blocks into sections: a heading is
   the first child of its OWN section, so EVERY heading matched and lost its top
   margin — which is why all six levels were separated from the text above by
   nothing but the previous paragraph's margin. */
.skw-md > .skw-md-section:first-child > .skw-md-heading:first-child,
.skw-md > .skw-md-heading:first-child { margin-top: 0; }
.skw-md h3.skw-md-heading { font-size: 1.12em; }
.skw-md h4.skw-md-heading { font-size: 1.04em; }
.skw-md h5.skw-md-heading, .skw-md h6.skw-md-heading { font-size: 1em; }
/* A heading's LEVEL is visible as an outline step, and the step is carried by
   the SECTION, not by the heading's own line: everything that belongs under a
   heading — the paragraph, the nested list, the quote, the code block, and any
   deeper heading — lives inside that section, so the indent continues instead of
   collapsing back to the card edge on the next line. In a card the type scale
   runs out of room (the tags are capped at h6, so levels 4-6 all render as h6);
   indentation is the cue that survives. data-indent is the number of steps this
   section adds over its PARENT, which makes nested sections sum to the level the
   writer typed even when levels are skipped. padding (not margin or text-indent)
   so a wrapped line keeps the step and a block's background stays at the card
   edge. Level 1 is the outline's left margin, so it does not move. The step is
   in em so it follows the card's font size, and .7em keeps the deepest level
   inside a sm card's text column. */
.skw-md .skw-md-section[data-indent="1"] { padding-left: .7em; }
.skw-md .skw-md-section[data-indent="2"] { padding-left: 1.4em; }
.skw-md .skw-md-section[data-indent="3"] { padding-left: 2.1em; }
.skw-md .skw-md-section[data-indent="4"] { padding-left: 2.8em; }
.skw-md .skw-md-section[data-indent="5"] { padding-left: 3.5em; }
.skw-md .skw-md-list { margin: .35em 0 .55em; padding-left: 1.15em; }
.skw-md .skw-md-list li { margin: .12em 0; }
.skw-md .skw-md-list li::marker { color: var(--skw-md-accent-ink, currentColor); }
.skw-md .skw-md-pre {
  margin: .45em 0; padding: 7px 9px; border-radius: 7px; overflow: auto;
  background: color-mix(in srgb, var(--skw-md-ink, currentColor) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--skw-md-ink, currentColor) 14%, transparent);
  font-size: .92em; line-height: 1.45; max-height: 180px;
}
.skw-md .skw-md-pre code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre; tab-size: 2; }
.skw-md .skw-md-code {
  padding: .08em .34em; border-radius: 4px; font-size: .94em;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  background: color-mix(in srgb, var(--skw-md-ink, currentColor) 11%, transparent);
}
.skw-md .skw-md-quote {
  margin: .4em 0; padding: .1em 0 .1em .7em;
  border-left: 2px solid var(--skw-md-accent, currentColor);
  color: color-mix(in srgb, var(--skw-md-ink, currentColor) 82%, transparent);
}
.skw-md .skw-md-rule { margin: .6em 0; border: 0; border-top: 1px solid color-mix(in srgb, var(--skw-md-ink, currentColor) 22%, transparent); }
.skw-md .skw-md-link { color: var(--skw-md-accent-ink, currentColor); text-decoration: underline; text-underline-offset: 2px; }
.skw-md .skw-md-link:hover { text-decoration-thickness: 2px; }
.skw-md .skw-md-table { margin: .45em 0; border-collapse: collapse; width: 100%; font-size: .94em; }
.skw-md .skw-md-table th, .skw-md .skw-md-table td {
  padding: 3px 6px; border: 1px solid color-mix(in srgb, var(--skw-md-ink, currentColor) 18%, transparent); text-align: left;
}
.skw-md .skw-md-table th { background: color-mix(in srgb, var(--skw-md-ink, currentColor) 7%, transparent); font-weight: 600; }
.skw-md .skw-md-task { display: inline-flex; align-items: baseline; gap: 5px; }
.skw-md .skw-md-box {
  display: inline-flex; align-items: center; justify-content: center;
  width: 12px; height: 12px; flex: none; border-radius: 3px; font-size: 9px; line-height: 1;
  border: 1px solid color-mix(in srgb, var(--skw-md-ink, currentColor) 40%, transparent);
}
.skw-md .skw-md-task[data-checked="true"] .skw-md-box { background: var(--skw-md-accent, currentColor); border-color: transparent; color: var(--skw-md-accent-ink, currentColor); }
.skw-md .skw-md-task[data-checked="true"] { opacity: .78; }

/* Composer preview pane: the same Markdown on a neutral sheet instead of a note.
   It needs NO palette overrides of its own: .skw-md above already resolves the
   middle layer to the theme tokens here (there is no .skw-note ancestor to
   supply --skw-note-*), so every .skw-md-* rule renders on both surfaces from
   one definition instead of a per-surface patch list. */
.skw-preview-box {
  min-height: 132px; max-height: 42vh; overflow: auto; padding: 9px 11px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  font-size: 13px; line-height: 20px;
}
.skw-preview-empty { margin: 0; color: var(--dsw-alias-label-tertiary); }
/* The sheet's reader: an existing note opens in this state (see the Composer
   component in view.tsx), so the title is text rather than an input and the tags
   are one muted line rather than pills — the pill palette is declared on
   .skw-note, which a sheet is not. */
.skw-sheet-read-title { margin: 0; font-size: 15px; line-height: 1.3; font-weight: 650; letter-spacing: -.1px; overflow-wrap: anywhere; }
.skw-sheet-read-tags { margin: 0; font-size: 11.5px; line-height: 1.4; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.skw-sheet-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
/* The composer's relation block: a quiet strip of linked-note chips with a
   direct way to add one. It is available in both reader and writer states, so a
   note can be related while only reading it. */
.skw-related { display: flex; flex-direction: column; gap: 6px; padding-top: 8px; border-top: 1px dashed var(--dsw-alias-border-l2); }
.skw-related-head { display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
.skw-related-add { padding: 0; border: 0; background: transparent; color: var(--dsw-alias-brand-primary); font-size: 11.5px; cursor: pointer; }
.skw-related-add:disabled { opacity: .5; cursor: default; }
.skw-related-empty { margin: 0; font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
.skw-related-list { display: flex; flex-wrap: wrap; gap: 6px; }
.skw-related-chip {
  display: inline-flex; align-items: center; gap: 4px; max-width: 100%;
  padding: 2px 4px 2px 8px; border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1);
}
.skw-related-open {
  max-width: 190px; padding: 0; border: 0; background: transparent; color: var(--dsw-alias-label-primary);
  font-size: 12px; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.skw-related-open:hover { text-decoration: underline; }
.skw-related-label { font-size: 10.5px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; }
.skw-related-remove { padding: 0 2px; border: 0; background: transparent; color: var(--dsw-alias-label-tertiary); font-size: 14px; line-height: 1; cursor: pointer; }
.skw-related-remove:hover { color: var(--dsw-alias-state-error-primary); }
.skw-sheet-row .skw-spacer { flex: 1; }
.skw-sizes { display: inline-flex; gap: 2px; }
.skw-size {
  height: 22px; min-width: 26px; padding: 0 8px; border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary);
  cursor: pointer; font-size: 11.5px;
}
.skw-size:hover { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l3); }
.skw-size[data-on="true"] { background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-base); border-color: transparent; }
.skw-size:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
/* The view switch is a small segment of its own, visually separated from the
   filter chips because it changes the whole surface rather than a subset. */
.skw-view-seg { border-left: 1px solid var(--dsw-alias-border-l2); padding-left: 10px; margin-left: 2px; }

/* Pastel palettes.
   Each note color defines five variables instead of one flat background, so the
   card, its edge, its accent (dot/rail/tags) and its tinted shadow all derive
   from the same hue. accent-ink is the readable text color for accents that
   sit on the paper. Dark mode restates every group: a single shared hex would
   either glow or go muddy on the dark shell. */
.skw-note[data-color="yellow"] {
  --skw-note-bg: #fdf7dc; --skw-note-edge: #ecdc9e; --skw-note-ink: #4a3d12;
  --skw-note-accent: #e0b53a; --skw-note-accent-ink: #8a6a0d; --skw-note-glow: #e8c86055;
}
.skw-note[data-color="pink"] {
  --skw-note-bg: #fde9ef; --skw-note-edge: #f2c9d6; --skw-note-ink: #5a2437;
  --skw-note-accent: #e78aa8; --skw-note-accent-ink: #a33d63; --skw-note-glow: #ef9ab855;
}
.skw-note[data-color="green"] {
  --skw-note-bg: #e7f6ea; --skw-note-edge: #c3e5cd; --skw-note-ink: #1d3f27;
  --skw-note-accent: #55b874; --skw-note-accent-ink: #2c7a47; --skw-note-glow: #6cc48c55;
}
.skw-note[data-color="blue"] {
  --skw-note-bg: #e6f1fd; --skw-note-edge: #c2daf1; --skw-note-ink: #1b3550;
  --skw-note-accent: #5b9de0; --skw-note-accent-ink: #2b6599; --skw-note-glow: #6ba5e055;
}
.skw-note[data-color="purple"] {
  --skw-note-bg: #efe9fd; --skw-note-edge: #d6c9f2; --skw-note-ink: #36264f;
  --skw-note-accent: #9b81e0; --skw-note-accent-ink: #5f3fa8; --skw-note-glow: #a68ee055;
}
.skw-note[data-color="orange"] {
  --skw-note-bg: #fdeee0; --skw-note-edge: #f1d3b4; --skw-note-ink: #4f2d12;
  --skw-note-accent: #e79a4e; --skw-note-accent-ink: #a45c16; --skw-note-glow: #edaa6a55;
}

body[data-ds-dark-theme] .skw-note[data-color="yellow"] {
  --skw-note-bg: #3d3822; --skw-note-edge: #524a2c; --skw-note-ink: #f2e8c6;
  --skw-note-accent: #e8c968; --skw-note-accent-ink: #f3dd9e; --skw-note-glow: #00000055;
}
body[data-ds-dark-theme] .skw-note[data-color="pink"] {
  --skw-note-bg: #3f2630; --skw-note-edge: #55323f; --skw-note-ink: #f7dee6;
  --skw-note-accent: #e78aa8; --skw-note-accent-ink: #f6bccd; --skw-note-glow: #00000055;
}
body[data-ds-dark-theme] .skw-note[data-color="green"] {
  --skw-note-bg: #203a29; --skw-note-edge: #2d5038; --skw-note-ink: #d8f0de;
  --skw-note-accent: #6cc48c; --skw-note-accent-ink: #a9e2bd; --skw-note-glow: #00000055;
}
body[data-ds-dark-theme] .skw-note[data-color="blue"] {
  --skw-note-bg: #1f3346; --skw-note-edge: #2b475f; --skw-note-ink: #d6e8fa;
  --skw-note-accent: #6ba5e0; --skw-note-accent-ink: #a8cdf0; --skw-note-glow: #00000055;
}
body[data-ds-dark-theme] .skw-note[data-color="purple"] {
  --skw-note-bg: #2f2846; --skw-note-edge: #41365c; --skw-note-ink: #e3dbf7;
  --skw-note-accent: #a68ee0; --skw-note-accent-ink: #c8b6f0; --skw-note-glow: #00000055;
}
body[data-ds-dark-theme] .skw-note[data-color="orange"] {
  --skw-note-bg: #3f2e1c; --skw-note-edge: #55402a; --skw-note-ink: #f7e0c9;
  --skw-note-accent: #e79a4e; --skw-note-accent-ink: #f4bd8c; --skw-note-glow: #00000055;
}

/* Composer sheet */
.skw-scrim { position: fixed; inset: 0; background: var(--dsw-alias-bg-mask-2); display: flex; align-items: center; justify-content: center; padding: 24px; z-index: 40; }
.skw-sheet { position: relative; width: min(560px, 100%); max-height: 86vh; display: flex; flex-direction: column; border-radius: 12px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); box-shadow: 0 12px 40px var(--dsw-alias-bg-mask-3); overflow: hidden; }
/* The composer sheet: large by default and sized by the user. These are the
   FALLBACKS only — the hook writes an explicit width/height inline, already
   clamped to the current window. They matter for the one frame before the
   client script runs, and for a user whose stored size has no viewport to fit.
   The 48px is SHEET_MARGIN * 2 (24px per side): if the two ever disagree, this
   max-height silently caps the sheet below the size the hook thinks it has,
   which shows up as the last few pixels of a downward drag doing nothing. It
   must stay in step with sheet-size.ts. */
.skw-sheet-composer { width: min(880px, 100%); height: min(680px, calc(100vh - 48px)); max-height: calc(100vh - 48px); }
/* Fill mode: the sheet's own fields keep their natural height and the editor
   takes everything left, so a taller sheet means MORE VISIBLE TEXT rather than
   more empty sheet. */
.skw-sheet-body[data-fill="true"] { flex: 1 1 auto; min-height: 0; overflow: auto; }
.skw-sheet-body[data-fill="true"] > .skw-input,
.skw-sheet-body[data-fill="true"] > .skw-sheet-row { flex: 0 0 auto; }
.skw-preview-fill { flex: 1 1 auto; min-height: 96px; max-height: none; }
/* A hint exposed to assistive technology only: a title attribute is not an
   accessible description, so the keyboard contract lives in real DOM text. */
.skw-sr-only {
  position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0;
  overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0;
}
/* The resize grip: a 22px corner, reachable by pointer, keyboard and double
   click. touch-action: none is what lets a touch drag resize instead of
   scrolling the page behind the scrim. */
.skw-sheet-grip {
  position: absolute; right: 2px; bottom: 2px; width: 22px; height: 22px;
  display: flex; align-items: center; justify-content: center;
  color: var(--dsw-alias-label-tertiary); cursor: nwse-resize;
  touch-action: none; border-radius: 4px; user-select: none;
}
.skw-sheet-grip:hover { color: var(--dsw-alias-label-secondary); }
.skw-sheet-grip:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; color: var(--dsw-alias-label-primary); }
/* The footer's buttons must never sit under the grip: the grip is 22px wide at
   right: 2px, so it occupies the rightmost 24px and 30px leaves 6px of air.
   Change the grip's size and this number together. */
.skw-sheet-composer .skw-sheet-foot { padding-right: 30px; }
.skw-sheet-head { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--dsw-alias-border-l1); font-weight: 600; }
.skw-sheet-body { padding: 12px 16px; display: flex; flex-direction: column; gap: 8px; overflow: auto; }
.skw-input, .skw-textarea { width: 100%; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); padding: 7px 10px; }
.skw-input:focus-visible, .skw-textarea:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skw-textarea { min-height: 132px; resize: vertical; line-height: 19px; }
.skw-swatches { display: flex; gap: 6px; align-items: center; }
.skw-swatch { width: 22px; height: 22px; border-radius: 50%; border: 2px solid transparent; cursor: pointer; padding: 0; }
.skw-swatch[data-on="true"] { border-color: var(--dsw-alias-label-primary); }
.skw-sheet-foot { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--dsw-alias-border-l1); }
.skw-sheet-foot .skw-spacer { flex: 1; }
.skw-hint { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.skw-error { margin: 0; padding: 6px 16px; font-size: 12px; color: var(--dsw-alias-state-error-primary); }

/* Association creation and selection actions.
   The handle is inside the card because the canvas card clips overflow; it is
   revealed on hover/focus for pointers and kept visible where hover does not
   exist. The dashed path is written imperatively by the pointer loop. */
.skw-link-handle {
  position: absolute; right: 4px; top: 50%; transform: translateY(-50%);
  width: 22px; height: 22px; display: inline-flex; align-items: center; justify-content: center;
  padding: 0; border: 1px solid transparent; border-radius: 50%;
  background: color-mix(in srgb, var(--skw-note-bg) 82%, transparent);
  color: var(--skw-note-ink); opacity: .32; cursor: grab; z-index: 2;
  transition: opacity .15s ease, background .15s ease;
  touch-action: none;
}
.skw-note:hover .skw-link-handle,
.skw-note:focus-within .skw-link-handle { opacity: 1; }
.skw-link-handle:hover { background: var(--skw-note-bg); }
.skw-link-handle:focus-visible { opacity: 1; outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
@media (hover: none) { .skw-link-handle { opacity: .75; } }
.skw-canvas[data-linking="true"] { cursor: crosshair; }
.skw-canvas[data-linking="true"] .skw-note { cursor: crosshair; }
/* Link mode: the whole card is the connector, so the whole card gets the
   crosshair and the handle is always readable. Without the mode the handle is
   faint but present — hiding it completely made the drag gesture undiscoverable. */
.skw-canvas[data-link-mode="true"] { cursor: crosshair; }
.skw-canvas[data-link-mode="true"] .skw-note { cursor: crosshair; }
.skw-canvas[data-link-mode="true"] .skw-link-handle { opacity: 1; }
.skw-dock-link[data-on="true"] {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent);
  color: var(--dsw-alias-brand-primary);
}
/* The mode's instruction sits above the dock, out of the cards' way, and is a
   status rather than a dialog: it never takes focus. Its Exit button does. */
.skw-link-mode-hint {
  position: absolute; left: 50%; bottom: 64px; transform: translateX(-50%); z-index: 15;
  display: flex; align-items: center; gap: 8px; max-width: calc(100% - 32px);
  padding: 5px 6px 5px 12px; border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 94%, transparent);
  backdrop-filter: blur(16px) saturate(1.4); -webkit-backdrop-filter: blur(16px) saturate(1.4);
  box-shadow: 0 10px 30px -8px var(--dsw-alias-bg-mask-2);
  color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px;
  white-space: nowrap; pointer-events: none;
}
.skw-link-mode-hint span { overflow: hidden; text-overflow: ellipsis; }
.skw-link-mode-hint button {
  flex: none; height: 22px; padding: 0 9px; border: 1px solid transparent;
  border-radius: 999px; background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary); font-size: 12px; cursor: pointer;
  pointer-events: auto;
}
.skw-link-mode-hint button:hover { color: var(--dsw-alias-label-primary); }
.skw-link-mode-hint button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skw-canvas .skw-note[data-link-target="true"] {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.skw-link-pending {
  position: absolute; pointer-events: none; overflow: visible;
  display: none;
}
.skw-link-pending .skw-link-line {
  stroke: var(--dsw-alias-brand-primary); opacity: .8;
  stroke-linecap: round; pointer-events: none;
}
/* The contextual "Disconnect" pill in the dock appears only while an edge is
   selected, so it never competes with the everyday controls. */
.skw-dock-disconnect {
  height: 28px; padding: 0 10px; flex: none;
  border: 1px solid transparent; border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent);
  color: var(--dsw-alias-state-error-primary); cursor: pointer;
  font-size: 12px; font-weight: 550; white-space: nowrap;
}
.skw-dock-disconnect:hover { background: var(--dsw-alias-state-error-secondary); color: var(--dsw-alias-label-primary-foreground); }
.skw-dock-disconnect:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
/* The link picker: a compact searchable list inside the shared sheet shell. */
.skw-picker { width: min(460px, 100%); max-height: min(560px, calc(100vh - 64px)); }
.skw-picker .skw-sheet-body { overflow: hidden; }
.skw-picker-list { display: flex; flex-direction: column; gap: 2px; overflow: auto; max-height: 340px; padding: 2px; }
.skw-picker-item {
  width: 100%; display: flex; align-items: center; gap: 10px; text-align: left;
  padding: 8px 10px; border: 1px solid transparent; border-radius: 8px;
  background: transparent; color: var(--dsw-alias-label-primary); cursor: pointer;
}
.skw-picker-item:hover { background: var(--dsw-alias-bg-layer-2); }
.skw-picker-item:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skw-picker-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; }
.skw-picker-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.skw-picker-title { font-size: 13px; line-height: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skw-picker-tags { font-size: 11px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.skw-picker-empty { margin: 14px 0; text-align: center; color: var(--dsw-alias-label-tertiary); }

/* Reduced motion: the wall uses movement to communicate (arrival, hover lift,
   dim transitions, the pending rubber band). None of it is required to use the
   feature, so a user who asked for less motion gets the final state directly. */
@media (prefers-reduced-motion: reduce) {
  .skw-note, .skw-note-links, .skw-links, .skw-link, .skw-link-line, .skw-link-dot,
  .skw-btn, .skw-capture-go, .skw-related-chip, .skw-link-handle {
    transition: none !important;
    animation: none !important;
  }
  .skw-canvas .skw-note[data-arrived="true"] { animation: none !important; }
}

/* Sidebar glyph */
.skw-glyph { display: block; }
`

/** One pastel swatch color for the composer's color picker. */
export const SWATCHES: ReadonlyArray<{ key: string; css: string }> = [
  { key: 'yellow', css: '#f7d774' },
  { key: 'pink', css: '#f5b8c8' },
  { key: 'green', css: '#a8d8b0' },
  { key: 'blue', css: '#a8cdf0' },
  { key: 'purple', css: '#c3b3ee' },
  { key: 'orange', css: '#f3b98a' },
]
