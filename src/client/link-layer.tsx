/**
 * The association layer: one SVG in the transformed world, under the cards.
 *
 * Why an SVG inside `.skw-world` instead of a separate screen-space overlay:
 * the world already carries pan and zoom as a single CSS transform, so the
 * curves move with the paper for free. A screen-space canvas would have to be
 * redrawn on every wheel/pan frame, which is exactly the re-render the canvas is
 * designed to avoid. The cost is that CSS transforms scale stroke widths too, so
 * every width/radius/font here is divided by the camera zoom to keep its SCREEN
 * size constant — see `safeZoom` below.
 *
 * The layer is purely presentational. It does not know about selection rules or
 * pointers; the wall passes a `focusKey`, and later interaction code adds the
 * hit handlers/CSS. Geometry is memoized on `links` + `boxes` only: zooming
 * changes widths, not paths, so a camera tick does not rebuild 2000 curves.
 *
 * Rendering order matters: the SVG is the first child of the world, so cards
 * paint over it and a line disappears under the card it touches. The line should
 * read as going BEHIND the paper, not across it.
 */

import { useMemo } from 'react'
import type { JSX } from 'react'
import { edgeKey, type Link } from '../types.js'
import { linkBounds, linkGeometry, type EdgeBox, type LinkGeometry } from './edges.js'

/** How many visible curves switch the layer into its quieter density mode. */
const DENSE_LINKS = 120

/** Screen-space stroke width at any zoom. */
const LINE_WIDTH = 1.6

/** Extra world-pixel padding around the curve set so dots and labels are not clipped. */
const BOUNDS_PADDING = 16

export interface LinkLayerProps {
  /** The associations to draw; the wall has already filtered them to visible notes. */
  links: readonly Link[]
  /** Geometry of each visible card, keyed by note id. */
  boxes: ReadonlyMap<string, EdgeBox>
  /** Camera scale; widths and radii are divided by it to stay constant on screen. */
  zoom: number
  /** The selected edge's key, if any. Only that edge draws its label. */
  focusKey?: string | null | undefined
  /** The selected note's id, if any; its incident edges are the related ones. */
  focusId?: string | null | undefined
  /**
   * Whether edges unrelated to `focusId` should dim.
   *
   * False for a selected note with no visible neighbours: dimming the entire
   * wall because the user clicked an isolated card reads as a broken state, so
   * the page keeps everything normal and only marks the card itself.
   */
  dimmed?: boolean | undefined
  /** Called when the user clicks or keyboard-selects an edge. */
  onSelect?: ((key: string) => void) | undefined
  /** Human titles for the endpoints, used in each edge's accessible name. */
  titles?: ReadonlyMap<string, string> | undefined
}

/** One drawable curve, with everything the layer needs at render time. */
interface RenderLink {
  key: string
  /** Endpoint ids, kept for the related/dim tone of a selected note. */
  from: string
  to: string
  label: string | undefined
  geometry: LinkGeometry
}

/**
 * Render the wall's associations.
 *
 * `null` when nothing is drawable: an empty graph, every edge filtered out, or
 * every endpoint missing from `boxes`. An empty SVG would still be a hit-test
 * surface and a compositing layer, so it is deliberately not mounted.
 */
export function LinkLayer({ links, boxes, zoom, focusKey = null, focusId = null, dimmed = false, onSelect, titles }: LinkLayerProps): JSX.Element | null {
  const items = useMemo<RenderLink[]>(() => {
    const next: RenderLink[] = []
    for (const link of links) {
      const from = boxes.get(link.from)
      const to = boxes.get(link.to)
      // A link to a note the current view hides has no geometry to draw. The
      // filter is here as well as in the wall: this component must stay safe
      // when it is reused with an unfiltered graph.
      if (from === undefined || to === undefined) continue
      const key = edgeKey(link.from, link.to)
      next.push({ key, from: link.from, to: link.to, label: link.label, geometry: linkGeometry(from, to, key) })
    }
    // Stable DOM order, so a re-render does not shuffle nodes and reset CSS
    // transitions (and so two screenshots of the same wall match).
    next.sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0))
    return next
  }, [links, boxes])

  const bounds = useMemo(() => (items.length === 0 ? null : linkBounds(items.map((item) => item.geometry), BOUNDS_PADDING)), [items])

  if (bounds === null) return null

  // Camera zoom is clamped to 0.35–2 by the view; the floor here only guards a
  // caller that passes 0/NaN and would otherwise divide into Infinity.
  const safeZoom = Math.max(0.1, zoom)
  const dotRadius = 2.5 / safeZoom
  const hitWidth = 14 / safeZoom
  const labelFont = 11 / safeZoom
  const labelHalo = 3 / safeZoom
  const density = items.length > DENSE_LINKS ? 'dense' : 'normal'

  return (
    <svg
      className="skw-links"
      data-density={density}
      data-count={items.length}
      style={{
        left: `${bounds.x}px`,
        top: `${bounds.y}px`,
        width: `${bounds.width}px`,
        height: `${bounds.height}px`,
      }}
      viewBox={`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`}
      aria-hidden="true"
    >
      {items.map((item) => {
        const focused = focusKey === item.key
        const related = focusId !== null && (item.from === focusId || item.to === focusId)
        // A selected link wins over a selected note: the two cannot both be
        // active, but computing one tone keeps the CSS contract single-valued.
        const tone = focusKey !== null
          ? (focused ? 'focus' : 'dim')
          : focusId !== null
            ? (related ? 'related' : dimmed ? 'dim' : 'normal')
            : 'normal'
        return (
          <g
            key={item.key}
            className="skw-link"
            data-key={item.key}
            data-tone={tone}
            data-focus={focused ? 'true' : undefined}
          >
            {/* A wide transparent stroke makes the line clickable without making
                it look thick; the root SVG is pointer-events:none, and this path
                is the one targetable descendant. */}
            <path
              className="skw-link-hit"
              d={item.geometry.d}
              strokeWidth={hitWidth}
              // Only edges the wall can DO something with are in the tab order;
              // an SVG path is otherwise a dead stop for a keyboard user.
              tabIndex={onSelect === undefined ? undefined : 0}
              role={onSelect === undefined ? undefined : 'button'}
              aria-label={onSelect === undefined
                ? undefined
                : `${titles?.get(item.from) ?? item.from} ↔ ${titles?.get(item.to) ?? item.to}`}
              onPointerDown={onSelect === undefined ? undefined : (event) => { event.stopPropagation() }}
              onClick={onSelect === undefined ? undefined : (event) => {
                event.stopPropagation()
                onSelect(item.key)
              }}
              onKeyDown={onSelect === undefined ? undefined : (event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                event.stopPropagation()
                onSelect(item.key)
              }}
            />
            <path className="skw-link-line" d={item.geometry.d} strokeWidth={LINE_WIDTH / safeZoom} />
            <circle className="skw-link-dot" cx={item.geometry.start.x} cy={item.geometry.start.y} r={dotRadius} />
            <circle className="skw-link-dot" cx={item.geometry.end.x} cy={item.geometry.end.y} r={dotRadius} />
            {/*
              Labels belong to the focused edge, not to every edge: at rest the
              wall should read as paper with faint threads, and a label is an
              annotation you asked to see. The halo keeps the text legible where
              it crosses its own curve.
            */}
            {focused && item.label !== undefined && item.label !== '' && (
              <text
                className="skw-link-label"
                x={item.geometry.mid.x}
                y={item.geometry.mid.y}
                textAnchor="middle"
                dominantBaseline="central"
                style={{ fontSize: `${labelFont}px`, strokeWidth: `${labelHalo}px` }}
              >
                {item.label}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}
