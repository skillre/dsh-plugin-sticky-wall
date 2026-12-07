/**
 * Link geometry: where a relation leaves one card and meets another.
 *
 * A card is a rotated rectangle whose height is the SAME estimate the packer
 * used (`estimateHeight`), not a measured DOM box. Endpoints therefore have to be
 * derived from that geometry, not from `getBoundingClientRect()`: the two agree
 * in a real browser, but only the estimate exists during layout and in tests.
 *
 * This module is deliberately pure and DOM-free. The link layer (T1206) renders
 * the strings it returns; the canvas can then keep panning and zooming without
 * re-measuring anything, and every edge case here is testable in Node.
 *
 * The shape choices:
 *
 * - **Endpoint on the border, with a gap.** The line starts where the ray from
 *   one card's centre to the other card's centre leaves the rotated rectangle,
 *   then retreats a few pixels along the same direction. Connecting centres would
 *   paint over the card; touching the border exactly reads as glued.
 * - **A quadratic curve, not a straight line.** The control point is offset along
 *   the normal by 6–12% of the distance, with the side chosen by a hash of the
 *   pair, so a graph looks drawn by hand and the same pair always curves the same
 *   way. Determinism matters for both screenshots and tests.
 * - **A short-distance fallback.** Cards that overlap or sit almost on top of
 *   each other would make a border-to-border line cross itself; below a few
 *   pixels the geometry degrades to a dot between the two centres instead of
 *   producing NaNs or a backwards curve.
 *
 * Coordinates are WORLD pixels at zoom 1, like the card layout. The caller puts
 * the SVG in the transformed world layer (or divides by the camera zoom for
 * screen-space widths); nothing here knows about the camera.
 */

import { estimateHeight } from '../layout.js'
import { WIDTH_PX, type Note, type NoteLayout } from '../types.js'

/** A point in world pixels. */
export interface Point {
  x: number
  y: number
}

/**
 * One card as link geometry needs it: a rotated rectangle by its centre.
 *
 * The centre form (rather than the layout's top-left corner) is what makes the
 * ray/rectangle intersection and the normal offset symmetrical. `rotate` is in
 * degrees, matching `NoteLayout`.
 */
export interface EdgeBox {
  /** World x of the card's centre. */
  cx: number
  /** World y of the card's centre. */
  cy: number
  /** Half the rendered width. */
  halfWidth: number
  /** Half the estimated rendered height. */
  halfHeight: number
  /** Rotation in degrees. */
  rotate: number
}

/** One rendered relation: its path plus the points the layer needs. */
export interface LinkGeometry {
  /** The association's stable key, carried through so a renderer can key a node. */
  key: string
  /** Where the curve starts, at the first card's border plus the gap. */
  start: Point
  /** Where the curve ends, at the second card's border plus the gap. */
  end: Point
  /** The quadratic control point, offset from the chord's midpoint. */
  control: Point
  /** The curve's midpoint (label anchor): `B(0.5)` of the quadratic. */
  mid: Point
  /** SVG path data: `M start Q control end`. */
  d: string
}

/** Axis-aligned bounds of a set of curves, already padded. */
export interface EdgeBounds {
  x: number
  y: number
  width: number
  height: number
}

/** How far the visible stroke stops short of the border, in world pixels. */
const ENDPOINT_GAP = 6

/**
 * Below this centre distance a border-to-border curve is meaningless: the two
 * boxes are effectively on top of each other, so the geometry becomes a short
 * dot-to-dot segment that the cards themselves hide.
 */
const SHORT_LINK = 16

/** Default padding around a curve set, so end dots and the stroke are not clipped. */
const BOUNDS_PADDING = 12

/** Round to two decimals for stable, compact path strings. */
function n(value: number): string {
  return (Math.round(value * 100) / 100).toString()
}

/**
 * Deterministic [0, 1) hash of a string.
 *
 * FNV-1a again, matching the spirit of `layout.ts`'s `unit()`: tiny, dependency
 * free, and stable across processes. It only decides which way a curve bends, so
 * a collision would mean two relations curve alike — never a wrong endpoint.
 */
function unit(text: string): number {
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) / 4294967296
}

/** The geometry box of one note at its effective layout. */
export function cardBoxOf(note: Note, layout: NoteLayout): EdgeBox {
  const width = WIDTH_PX[layout.width]
  const height = estimateHeight(note, layout.width)
  return {
    cx: layout.x + width / 2,
    cy: layout.y + height / 2,
    halfWidth: width / 2,
    halfHeight: height / 2,
    rotate: layout.rotate,
  }
}

/**
 * Where the ray from the box's centre towards `(towardX, towardY)` leaves the
 * rotated rectangle, then moves `gap` further along that ray.
 *
 * The intersection is computed in CARD-LOCAL coordinates: rotate the direction
 * by `-rotate`, clip it against the axis-aligned half-extents, rotate the hit
 * back. That is cheaper and more exact than intersecting four world-space edges,
 * and it handles the degenerate cases (a direction that is exactly horizontal,
 * a zero-sized box) without special-casing the rotation.
 *
 * A target at the exact centre has no direction; it falls back to the box's
 * right edge so the result is always a finite point instead of NaN.
 */
export function boundaryPoint(box: EdgeBox, towardX: number, towardY: number, gap = 0): Point {
  const halfWidth = Math.max(0, box.halfWidth)
  const halfHeight = Math.max(0, box.halfHeight)

  let dx = towardX - box.cx
  let dy = towardY - box.cy
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) {
    dx = 1
    dy = 0
  }
  const length = Math.hypot(dx, dy)
  const ux = dx / length
  const uy = dy / length

  const radians = (box.rotate * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  // World direction -> card-local direction.
  const lx = dx * cos + dy * sin
  const ly = -dx * sin + dy * cos
  const tx = Math.abs(lx) < 1e-9 ? Number.POSITIVE_INFINITY : halfWidth / Math.abs(lx)
  const ty = Math.abs(ly) < 1e-9 ? Number.POSITIVE_INFINITY : halfHeight / Math.abs(ly)
  const t = Math.min(tx, ty)
  const borderX = Number.isFinite(t) ? lx * t : 0
  const borderY = Number.isFinite(t) ? ly * t : 0

  // Card-local border point -> world offset.
  const worldX = borderX * cos - borderY * sin
  const worldY = borderX * sin + borderY * cos
  return {
    x: box.cx + worldX + ux * gap,
    y: box.cy + worldY + uy * gap,
  }
}

/**
 * How far the control point is offset from the chord, in world pixels.
 *
 * Magnitude is 6–12% of the link length; the sign is a separate hash bit, so two
 * relations of the same length bend to opposite sides about half the time. Both
 * derive from `key`, which must be the stable undirected edge key: the same pair
 * then always produces the same curve, whichever way round the caller iterates.
 */
export function curvatureOf(key: string, distance: number): number {
  if (!(distance > 0) || !Number.isFinite(distance)) return 0
  const magnitude = (0.06 + 0.06 * unit(key)) * distance
  const sign = unit(`${key}\u0000side`) < 0.5 ? -1 : 1
  return magnitude * sign
}

/** A degenerate but finite geometry for two boxes that overlap. */
function shortGeometry(a: EdgeBox, b: EdgeBox, key: string): LinkGeometry {
  const start = { x: a.cx, y: a.cy }
  const end = { x: b.cx, y: b.cy }
  const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
  return {
    key,
    start,
    end,
    control: mid,
    mid,
    d: `M ${n(start.x)} ${n(start.y)} Q ${n(mid.x)} ${n(mid.y)} ${n(end.x)} ${n(end.y)}`,
  }
}

/**
 * One link's curve between two card boxes.
 *
 * `key` is the undirected association key (see `edgeKey` in `src/links.ts`); it
 * only controls the bend, never the endpoints. The result is deterministic for
 * the same boxes and key, which is what lets the layer skip work when neither
 * moved.
 */
export function linkGeometry(a: EdgeBox, b: EdgeBox, key: string): LinkGeometry {
  const dx = b.cx - a.cx
  const dy = b.cy - a.cy
  const distance = Math.hypot(dx, dy)
  if (!Number.isFinite(distance) || distance <= SHORT_LINK) return shortGeometry(a, b, key)

  const start = boundaryPoint(a, b.cx, b.cy, ENDPOINT_GAP)
  const end = boundaryPoint(b, a.cx, a.cy, ENDPOINT_GAP)

  // Unit direction and its normal. The normal is where the curve bulges; the
  // magnitude comes from curvatureOf so the sign and the amount share one key.
  const ux = dx / distance
  const uy = dy / distance
  const bend = curvatureOf(key, distance)
  const control = {
    x: (start.x + end.x) / 2 - uy * bend,
    y: (start.y + end.y) / 2 + ux * bend,
  }
  // B(0.5) of a quadratic: a quarter of each endpoint plus half the control.
  const mid = {
    x: 0.25 * start.x + 0.5 * control.x + 0.25 * end.x,
    y: 0.25 * start.y + 0.5 * control.y + 0.25 * end.y,
  }

  return {
    key,
    start,
    end,
    control,
    mid,
    d: `M ${n(start.x)} ${n(start.y)} Q ${n(control.x)} ${n(control.y)} ${n(end.x)} ${n(end.y)}`,
  }
}

/**
 * Bounds covering every curve in `geometries`, padded.
 *
 * A quadratic stays inside the convex hull of its start, control and end points,
 * so those three are enough; the label's `mid` point is on the curve and already
 * inside. Returns `null` for an empty set so the layer can skip mounting an SVG
 * instead of sizing one to a meaningless zero rectangle.
 */
export function linkBounds(geometries: readonly LinkGeometry[], padding = BOUNDS_PADDING): EdgeBounds | null {
  if (geometries.length === 0) return null
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const geometry of geometries) {
    for (const point of [geometry.start, geometry.control, geometry.end]) {
      minX = Math.min(minX, point.x)
      minY = Math.min(minY, point.y)
      maxX = Math.max(maxX, point.x)
      maxY = Math.max(maxY, point.y)
    }
  }
  const pad = Math.max(0, padding)
  return {
    x: minX - pad,
    y: minY - pad,
    width: Math.max(1, maxX - minX + pad * 2),
    height: Math.max(1, maxY - minY + pad * 2),
  }
}
