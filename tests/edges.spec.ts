import { describe, expect, it } from 'vitest'
import {
  boundaryPoint,
  cardBoxOf,
  curvatureOf,
  linkBounds,
  linkGeometry,
  type EdgeBox,
  type Point,
} from '../src/client/edges.js'
import { estimateHeight } from '../src/layout.js'
import { WIDTH_PX, type Note, type NoteLayout } from '../src/types.js'

/**
 * Link geometry is pure math over a card's estimated box, so every awkward case
 * a real wall produces can be pinned here without a browser: rotated cards,
 * horizontal and vertical neighbours, overlapping cards, and the deterministic
 * bend that makes two screenshots of the same wall identical.
 */

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note-1',
    title: '',
    body: 'hello',
    tags: [],
    color: 'yellow',
    pinned: false,
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    layout: null,
    ...overrides,
  }
}

function makeLayout(overrides: Partial<NoteLayout> = {}): NoteLayout {
  return { x: 0, y: 0, rotate: 0, width: 'md', ...overrides }
}

function box(cx: number, cy: number, halfWidth = 50, halfHeight = 30, rotate = 0): EdgeBox {
  return { cx, cy, halfWidth, halfHeight, rotate }
}

/** A card's local coordinates, the frame `boundaryPoint` computes in. */
function local(box: EdgeBox, point: Point): Point {
  const radians = (box.rotate * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const dx = point.x - box.cx
  const dy = point.y - box.cy
  return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos }
}

describe('cardBoxOf', () => {
  it('centres the layout top-left on the rendered card and keeps its tilt', () => {
    const note = makeNote({ body: 'hello' })
    const layout = makeLayout({ x: 10, y: 20, rotate: 4.5, width: 'md' })
    const geometry = cardBoxOf(note, layout)

    expect(geometry.cx).toBe(10 + WIDTH_PX.md / 2)
    expect(geometry.cy).toBe(20 + estimateHeight(note, 'md') / 2)
    expect(geometry.halfWidth).toBe(WIDTH_PX.md / 2)
    expect(geometry.halfHeight).toBe(estimateHeight(note, 'md') / 2)
    expect(geometry.rotate).toBe(4.5)
  })

  it('uses the preset width that the layout actually asks for', () => {
    const note = makeNote({ body: 'x'.repeat(120) })
    const small = cardBoxOf(note, makeLayout({ width: 'sm' }))
    const large = cardBoxOf(note, makeLayout({ width: 'lg' }))
    expect(small.halfWidth).toBe(WIDTH_PX.sm / 2)
    expect(large.halfWidth).toBe(WIDTH_PX.lg / 2)
    // Height is the estimate for THAT preset, not a monotonic function of width:
    // a wider card wraps the same text into fewer lines, so it can be shorter.
    expect(small.halfHeight).toBe(estimateHeight(note, 'sm') / 2)
    expect(large.halfHeight).toBe(estimateHeight(note, 'lg') / 2)
    expect(large.halfHeight).toBeLessThan(small.halfHeight)
  })
})

describe('boundaryPoint', () => {
  it('hits each edge of an axis-aligned box', () => {
    const centre = box(0, 0)
    expect(boundaryPoint(centre, 100, 0)).toEqual({ x: 50, y: 0 })
    expect(boundaryPoint(centre, -100, 0)).toEqual({ x: -50, y: 0 })
    expect(boundaryPoint(centre, 0, 100)).toEqual({ x: 0, y: 30 })
    expect(boundaryPoint(centre, 0, -100)).toEqual({ x: 0, y: -30 })
  })

  it('clips a diagonal to whichever half-extent is reached first', () => {
    // Direction (1,1): the y half-extent (30) is reached before the x one (50),
    // so the intersection is (30,30), not (50,50).
    expect(boundaryPoint(box(0, 0), 100, 100)).toEqual({ x: 30, y: 30 })
  })

  it('retreats along the ray by the gap, outside the border', () => {
    const point = boundaryPoint(box(0, 0), 100, 0, 6)
    expect(point.x).toBeCloseTo(56)
    expect(point.y).toBeCloseTo(0)

    const diagonal = boundaryPoint(box(0, 0), 100, 100, 6)
    expect(diagonal.x).toBeCloseTo(30 + 6 / Math.SQRT2)
    expect(diagonal.y).toBeCloseTo(30 + 6 / Math.SQRT2)
  })

  it('takes the rotation into account when clipping', () => {
    // A card rotated 90° turns its width into the vertical extent: approaching
    // from the right now leaves through the (rotated) top edge.
    const rotated = box(0, 0, 50, 30, 90)
    const point = boundaryPoint(rotated, 100, 0)
    expect(point.x).toBeCloseTo(30)
    expect(point.y).toBeCloseTo(0)
    // In card-local coordinates the ray leaves through the top/bottom edge, so
    // it is the half-HEIGHT (30) that limits it after the 90° turn.
    const pointLocal = local(rotated, point)
    expect(Math.abs(pointLocal.y)).toBeCloseTo(30, 6)
    expect(Math.abs(pointLocal.x)).toBeLessThanOrEqual(50 + 1e-9)
  })

  it('falls back to the right edge when the target is the centre itself', () => {
    expect(boundaryPoint(box(5, 5), 5, 5)).toEqual({ x: 55, y: 5 })
  })

  it('stays finite for a zero-sized box', () => {
    expect(boundaryPoint(box(7, 9, 0, 0), 100, 0)).toEqual({ x: 7, y: 9 })
  })
})

describe('curvatureOf', () => {
  it('is deterministic for a pair and a distance', () => {
    const first = curvatureOf('a|b', 300)
    expect(curvatureOf('a|b', 300)).toBe(first)
    expect(first).not.toBe(0)
  })

  it('stays within 6–12% of the distance', () => {
    for (const key of ['a|b', 'c|d', 'note-1|note-2', 'x|y']) {
      const bend = Math.abs(curvatureOf(key, 200))
      expect(bend).toBeGreaterThanOrEqual(12 - 1e-9)
      expect(bend).toBeLessThanOrEqual(24 + 1e-9)
    }
  })

  it('has no bend when there is no distance', () => {
    expect(curvatureOf('a|b', 0)).toBe(0)
    expect(curvatureOf('a|b', Number.POSITIVE_INFINITY)).toBe(0)
  })
})

describe('linkGeometry', () => {
  it('runs between the facing borders of two horizontal neighbours', () => {
    const left = box(0, 0)
    const right = box(300, 0)
    const geometry = linkGeometry(left, right, 'a|b')

    expect(geometry.start).toEqual({ x: 56, y: 0 })
    expect(geometry.end).toEqual({ x: 244, y: 0 })
    // The control point sits on the chord's midpoint in x; only its y bulges.
    expect(geometry.control.x).toBeCloseTo(150)
    expect(geometry.mid.x).toBeCloseTo(150)
    expect(geometry.mid.y).toBeCloseTo(geometry.control.y / 2)
    expect(geometry.d.startsWith('M 56 0 Q 150 ')).toBe(true)
  })

  it('bulges sideways for vertical neighbours', () => {
    const top = box(0, 0)
    const bottom = box(0, 300)
    const geometry = linkGeometry(top, bottom, 'a|b')

    expect(geometry.start).toEqual({ x: 0, y: 36 })
    expect(geometry.end).toEqual({ x: 0, y: 264 })
    expect(geometry.control.y).toBeCloseTo(150)
    expect(geometry.control.x).not.toBe(0)
  })

  it('keeps the endpoints on the rotated border, on the centre-to-centre ray', () => {
    const left = box(0, 0, 50, 30, 12)
    const right = box(300, 80, 50, 30, -7)
    const geometry = linkGeometry(left, right, 'a|b')

    for (const [card, point, other] of [[left, geometry.start, right], [right, geometry.end, left]] as const) {
      // The point is outside the card by at most the endpoint gap, and never
      // inside it: the curve must start at the border, not under the card.
      const pointLocal = local(card, point)
      const edgeDistance = Math.max(
        Math.abs(pointLocal.x) / card.halfWidth,
        Math.abs(pointLocal.y) / card.halfHeight,
      )
      expect(edgeDistance).toBeGreaterThanOrEqual(1 - 1e-9)
      expect(edgeDistance).toBeLessThanOrEqual(1.2)

      // It still lies on the ray from this card's centre to the other's, which
      // is what makes a gap retreat look like the line "leaving" the card.
      const dx = other.cx - card.cx
      const dy = other.cy - card.cy
      const cross = dx * (point.y - card.cy) - dy * (point.x - card.cx)
      expect(Math.abs(cross)).toBeLessThan(1e-6)
    }
  })

  it('degrades to a dot-to-dot curve for two overlapping cards', () => {
    const geometry = linkGeometry(box(0, 0), box(10, 0), 'a|b')
    expect(geometry.start).toEqual({ x: 0, y: 0 })
    expect(geometry.end).toEqual({ x: 10, y: 0 })
    expect(geometry.d).toBe('M 0 0 Q 5 0 10 0')
  })

  it('stays finite when both centres coincide', () => {
    const geometry = linkGeometry(box(40, 50), box(40, 50), 'a|b')
    expect(geometry.start).toEqual({ x: 40, y: 50 })
    expect(geometry.end).toEqual({ x: 40, y: 50 })
    expect(geometry.d).not.toContain('NaN')
    expect(geometry.d).not.toContain('Infinity')
  })

  it('produces the same curve twice and different curves for different pairs', () => {
    const left = box(0, 0)
    const right = box(300, 0)
    expect(linkGeometry(left, right, 'a|b')).toEqual(linkGeometry(left, right, 'a|b'))
    expect(linkGeometry(left, right, 'a|b').control).not.toEqual(linkGeometry(left, right, 'a|c').control)
  })
})

describe('linkBounds', () => {
  it('returns null for an empty graph so the layer can skip its SVG', () => {
    expect(linkBounds([])).toBeNull()
  })

  it('covers the curve, its control point and the padding', () => {
    const geometry = linkGeometry(box(0, 0), box(300, 0), 'a|b')
    const bounds = linkBounds([geometry])!
    expect(bounds.x).toBeCloseTo(56 - 12)
    expect(bounds.y).toBeCloseTo(Math.min(geometry.start.y, geometry.control.y, geometry.end.y) - 12)
    expect(bounds.width).toBeGreaterThan(244 - 56)
    expect(bounds.height).toBeGreaterThanOrEqual(Math.abs(geometry.control.y) + 24 - 1e-9)
  })

  it('unions several curves and keeps a usable rectangle when they collapse', () => {
    const first = linkGeometry(box(0, 0), box(300, 0), 'a|b')
    const second = linkGeometry(box(0, 0), box(0, 300), 'a|c')
    const union = linkBounds([first, second])!
    expect(union.x).toBeLessThanOrEqual(first.start.x)
    expect(union.y).toBeLessThanOrEqual(second.start.y)
    expect(union.width).toBeGreaterThan(0)
    expect(union.height).toBeGreaterThan(0)

    const collapsed = linkGeometry(box(0, 0), box(0, 0), 'a|b')
    const zero = linkBounds([collapsed], 0)!
    expect(zero.width).toBeGreaterThanOrEqual(1)
    expect(zero.height).toBeGreaterThanOrEqual(1)
  })
})
