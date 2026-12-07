// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LinkLayer } from '../src/client/link-layer.jsx'
import type { EdgeBox } from '../src/client/edges.js'
import { edgeKey, type Link } from '../src/types.js'

/**
 * The link layer is the only place the association graph becomes pixels.
 *
 * These tests pin the contract T1207/T1208 build on: one curve per drawable
 * edge, screen-constant widths at every zoom, focused labels only, a density
 * mode for busy walls, and no empty SVG when there is nothing to draw.
 */

afterEach(cleanup)

function boxes(entries: Array<[string, number, number]>): Map<string, EdgeBox> {
  const map = new Map<string, EdgeBox>()
  for (const [id, cx, cy] of entries) {
    map.set(id, { cx, cy, halfWidth: 50, halfHeight: 30, rotate: 0 })
  }
  return map
}

const pair: Link = { from: 'a', to: 'b' }
const pairKey = edgeKey(pair.from, pair.to)

function renderLayer(links: Link[], map = boxes([['a', 0, 0], ['b', 300, 0]]), zoom = 1, focusKey: string | null = null) {
  return render(<LinkLayer links={links} boxes={map} zoom={zoom} focusKey={focusKey} />)
}

describe('LinkLayer', () => {
  it('draws one curve, two endpoint dots and a hit target per edge', () => {
    const { container } = renderLayer([pair])
    const svg = container.querySelector('svg.skw-links') as SVGSVGElement
    expect(svg).not.toBeNull()
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('data-count')).toBe('1')
    expect(svg.getAttribute('data-density')).toBe('normal')
    expect(svg.querySelectorAll('.skw-link-line')).toHaveLength(1)
    expect(svg.querySelectorAll('.skw-link-dot')).toHaveLength(2)
    expect(svg.querySelectorAll('.skw-link-hit')).toHaveLength(1)

    const viewBox = svg.getAttribute('viewBox')?.split(' ').map(Number) ?? []
    expect(viewBox).toHaveLength(4)
    expect(viewBox[2]).toBeGreaterThan(0)
    expect(viewBox[3]).toBeGreaterThan(0)
  })

  it('keeps line, dot and hit sizes constant on screen at every zoom', () => {
    const one = renderLayer([pair], undefined, 1)
    const line = one.container.querySelector('.skw-link-line') as SVGPathElement
    const dot = one.container.querySelector('.skw-link-dot') as SVGCircleElement
    const hit = one.container.querySelector('.skw-link-hit') as SVGPathElement
    expect(line.getAttribute('stroke-width')).toBe('1.6')
    expect(dot.getAttribute('r')).toBe('2.5')
    expect(hit.getAttribute('stroke-width')).toBe('14')

    cleanup()
    const two = renderLayer([pair], undefined, 2)
    expect((two.container.querySelector('.skw-link-line') as SVGPathElement).getAttribute('stroke-width')).toBe('0.8')
    expect((two.container.querySelector('.skw-link-dot') as SVGCircleElement).getAttribute('r')).toBe('1.25')

    cleanup()
    const half = renderLayer([pair], undefined, 0.5)
    expect((half.container.querySelector('.skw-link-line') as SVGPathElement).getAttribute('stroke-width')).toBe('3.2')
    expect((half.container.querySelector('.skw-link-dot') as SVGCircleElement).getAttribute('r')).toBe('5')
  })

  it('only shows a label on the focused edge', () => {
    const labelled: Link = { from: 'a', to: 'b', label: 'related' }
    const unfocused = renderLayer([labelled])
    expect(unfocused.container.querySelector('.skw-link-label')).toBeNull()
    cleanup()

    const focused = renderLayer([labelled], undefined, 1, pairKey)
    const label = focused.container.querySelector('.skw-link-label') as SVGTextElement
    expect(label).not.toBeNull()
    expect(label.textContent).toBe('related')
    expect(label.getAttribute('x')).not.toBeNull()
    // The focused group is marked for CSS, not re-coloured inline.
    expect(focused.container.querySelector('g.skw-link')?.getAttribute('data-focus')).toBe('true')
  })

  it('switches to the quiet density mode for a busy graph', () => {
    const map = new Map<string, EdgeBox>()
    const links: Link[] = []
    for (let index = 0; index < 121; index += 1) {
      map.set(`n${index}`, { cx: index * 20, cy: 0, halfWidth: 50, halfHeight: 30, rotate: 0 })
      links.push({ from: 'n0', to: `n${index + 1}` })
    }
    map.set('n121', { cx: 2420, cy: 0, halfWidth: 50, halfHeight: 30, rotate: 0 })
    const { container } = renderLayer(links, map)
    const svg = container.querySelector('svg.skw-links') as SVGSVGElement
    expect(svg.getAttribute('data-count')).toBe('121')
    expect(svg.getAttribute('data-density')).toBe('dense')
    expect(svg.querySelectorAll('.skw-link-line')).toHaveLength(121)
  })

  it('draws nothing at all when no edge has two visible endpoints', () => {
    const empty = renderLayer([])
    expect(empty.container.querySelector('.skw-links')).toBeNull()
    cleanup()

    const dangling = renderLayer([{ from: 'a', to: 'gone' }])
    expect(dangling.container.querySelector('.skw-links')).toBeNull()
  })

  it('orders the edges by their undirected key, whatever order they arrive in', () => {
    const map = boxes([['a', 0, 0], ['b', 300, 0], ['c', 0, 300]])
    const first = renderLayer([{ from: 'c', to: 'a' }, { from: 'a', to: 'b' }], map)
    const keys = [...first.container.querySelectorAll('g.skw-link')].map((group) => group.getAttribute('data-key'))
    expect(keys).toEqual([...keys].sort())
    cleanup()
    const reversed = renderLayer([{ from: 'a', to: 'b' }, { from: 'c', to: 'a' }], map)
    expect([...reversed.container.querySelectorAll('g.skw-link')].map((group) => group.getAttribute('data-key'))).toEqual(keys)
  })
})

describe('LinkLayer selection tones', () => {
  it('marks the incident edges related and the rest dim around a focused note', () => {
    const map = boxes([['a', 0, 0], ['b', 300, 0], ['c', 0, 300]])
    const { container } = render(
      <LinkLayer
        links={[{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }]}
        boxes={map}
        zoom={1}
        focusId="a"
        dimmed
      />,
    )
    const groups = [...container.querySelectorAll('g.skw-link')]
    const byKey = new Map(groups.map((group) => [group.getAttribute('data-key'), group]))
    expect(byKey.get(edgeKey('a', 'b'))?.getAttribute('data-tone')).toBe('related')
    expect(byKey.get(edgeKey('b', 'c'))?.getAttribute('data-tone')).toBe('dim')
  })

  it('keeps every edge normal for a focused note with nothing related, and focuses a selected edge', () => {
    const map = boxes([['a', 0, 0], ['b', 300, 0], ['c', 0, 300]])
    const plain = render(<LinkLayer links={[{ from: 'b', to: 'c' }]} boxes={map} zoom={1} focusId="a" dimmed={false} />)
    expect(plain.container.querySelector('g.skw-link')?.getAttribute('data-tone')).toBe('normal')
    cleanup()

    const selected = render(
      <LinkLayer
        links={[{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }]}
        boxes={map}
        zoom={1}
        focusKey={edgeKey('a', 'b')}
      />,
    )
    const groups = [...selected.container.querySelectorAll('g.skw-link')]
    const byKey = new Map(groups.map((group) => [group.getAttribute('data-key'), group]))
    expect(byKey.get(edgeKey('a', 'b'))?.getAttribute('data-tone')).toBe('focus')
    expect(byKey.get(edgeKey('b', 'c'))?.getAttribute('data-tone')).toBe('dim')
  })
})


describe('LinkLayer keyboard selection', () => {
  it('exposes each edge as a labelled button and selects it with Enter', () => {
    const onSelect = vi.fn()
    const { container } = render(
      <LinkLayer
        links={[{ from: 'a', to: 'b' }]}
        boxes={boxes([['a', 0, 0], ['b', 300, 0]])}
        zoom={1}
        onSelect={onSelect}
        titles={new Map([['a', 'Alpha'], ['b', 'Beta']])}
      />,
    )
    const hit = container.querySelector('.skw-link-hit') as SVGPathElement
    expect(hit.getAttribute('tabindex')).toBe('0')
    expect(hit.getAttribute('role')).toBe('button')
    expect(hit.getAttribute('aria-label')).toBe('Alpha ↔ Beta')
    fireEvent.keyDown(hit, { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledWith(pairKey)
  })

  it('keeps paths out of the tab order when the layer is read-only', () => {
    const { container } = renderLayer([pair])
    expect((container.querySelector('.skw-link-hit') as SVGPathElement).hasAttribute('tabindex')).toBe(false)
  })
})
