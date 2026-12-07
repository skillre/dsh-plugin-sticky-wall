import { describe, expect, it } from 'vitest'
import {
  LINKS_FILE_NAME,
  LINKS_VERSION,
  dedupeLinks,
  edgeKey,
  normalizeLink,
  parseLinksFile,
  pruneLinks,
  serializeLinksFile,
} from '../src/links.js'
import { LIMITS, type Link } from '../src/types.js'

/**
 * The links file is the wall's whole graph, so its format is a contract:
 * hand-editable JSON, one undirected edge per pair, never a thrown error on a
 * bad file, and stable bytes for a stable graph. None of that needs a
 * filesystem; the store owns I/O and this module only validates and serializes.
 */

/** A typed link with an optional label, without repeating the shape. */
function link(from: string, to: string, label?: string): Link {
  return label === undefined ? { from, to } : { from, to, label }
}

describe('edgeKey', () => {
  it('maps both spellings of an undirected pair to one key', () => {
    expect(edgeKey('note-a', 'note-b')).toBe(edgeKey('note-b', 'note-a'))
  })

  it('keeps different pairs apart', () => {
    expect(edgeKey('a', 'b')).not.toBe(edgeKey('a', 'c'))
    expect(edgeKey('a', 'b')).not.toBe(edgeKey('b', 'a') + 'x')
  })

  it('is stable across ids that use every legal character', () => {
    const ids = ['A', 'a', '_', '-', '0', 'z']
    for (const left of ids) {
      for (const right of ids) {
        if (left === right) continue
        expect(edgeKey(left, right)).toBe(edgeKey(right, left))
      }
    }
  })
})

describe('normalizeLink', () => {
  it('accepts a plain pair and trims its endpoints', () => {
    expect(normalizeLink({ from: '  note-a ', to: 'note-b\t' })).toEqual(link('note-a', 'note-b'))
  })

  it('keeps a normalized label and drops a blank one', () => {
    expect(normalizeLink({ from: 'a', to: 'b', label: '  related   notes ' })).toEqual(link('a', 'b', 'related notes'))
    expect(normalizeLink({ from: 'a', to: 'b', label: '   ' })).toEqual(link('a', 'b'))
  })

  it('truncates an overlong label like a note title is truncated', () => {
    const long = 'x'.repeat(LIMITS.linkLabel + 20)
    const normalized = normalizeLink({ from: 'a', to: 'b', label: long })
    expect(normalized?.label).toHaveLength(LIMITS.linkLabel)
  })

  it('ignores a non-string label but keeps the edge', () => {
    expect(normalizeLink({ from: 'a', to: 'b', label: 42 })).toEqual(link('a', 'b'))
    expect(normalizeLink({ from: 'a', to: 'b', label: null })).toEqual(link('a', 'b'))
  })

  it('rejects a self-link', () => {
    expect(normalizeLink({ from: 'a', to: 'a' })).toBeNull()
  })

  it('rejects an endpoint that could not be a note id', () => {
    expect(normalizeLink({ from: '', to: 'b' })).toBeNull()
    expect(normalizeLink({ from: 'a', to: 'b c' })).toBeNull()
    expect(normalizeLink({ from: '../a', to: 'b' })).toBeNull()
    expect(normalizeLink({ from: 'a'.repeat(129), to: 'b' })).toBeNull()
  })

  it('rejects anything that is not an object pair', () => {
    expect(normalizeLink(null)).toBeNull()
    expect(normalizeLink([])).toBeNull()
    expect(normalizeLink('a|b')).toBeNull()
    expect(normalizeLink({ to: 'b' })).toBeNull()
  })

  it('ignores keys it does not own', () => {
    expect(normalizeLink({ from: 'a', to: 'b', color: 'pink', style: 'dashed' })).toEqual(link('a', 'b'))
  })
})

describe('dedupeLinks', () => {
  it('collapses both orientations of one pair, keeping the first spelling', () => {
    const input = [link('b', 'a', 'first'), link('a', 'b', 'second'), link('a', 'c')]
    expect(dedupeLinks(input)).toEqual([link('b', 'a', 'first'), link('a', 'c')])
  })

  it('keeps the input order of first occurrences', () => {
    const input = [link('z', 'y'), link('a', 'b'), link('y', 'z')]
    expect(dedupeLinks(input).map((entry) => `${entry.from}>${entry.to}`)).toEqual(['z>y', 'a>b'])
  })

  it('does not mutate its input', () => {
    const input = [link('a', 'b'), link('b', 'a')]
    dedupeLinks(input)
    expect(input).toHaveLength(2)
  })
})

describe('pruneLinks', () => {
  it('drops edges with an endpoint the wall no longer has', () => {
    const ids = new Set(['a', 'b', 'c'])
    const input = [link('a', 'b'), link('a', 'gone'), link('gone', 'c')]
    expect(pruneLinks(input, ids)).toEqual([link('a', 'b')])
  })

  it('keeps archived-but-present endpoints, because the id set includes them', () => {
    // The caller builds `existingIds` from the directory listing, and archiving
    // keeps the file: the relation must come back when the note is restored.
    const ids = new Set(['live', 'archived'])
    expect(pruneLinks([link('live', 'archived')], ids)).toEqual([link('live', 'archived')])
  })

  it('does not mutate its input', () => {
    const input = [link('a', 'gone')]
    pruneLinks(input, new Set(['a']))
    expect(input).toHaveLength(1)
  })
})

describe('parseLinksFile', () => {
  it('reads a versioned graph', () => {
    const text = JSON.stringify({ version: LINKS_VERSION, links: [link('a', 'b', 'rel')] })
    expect(parseLinksFile(text)).toEqual({ links: [link('a', 'b', 'rel')] })
  })

  it('accepts a hand-written graph without a version', () => {
    expect(parseLinksFile(JSON.stringify({ links: [link('a', 'b')] }))).toEqual({ links: [link('a', 'b')] })
  })

  it('tolerates a UTF-8 BOM', () => {
    const text = `\uFEFF${JSON.stringify({ version: 1, links: [link('a', 'b')] })}`
    expect(parseLinksFile(text).links).toEqual([link('a', 'b')])
  })

  it('collapses duplicate pairs in either orientation', () => {
    const text = JSON.stringify({ version: 1, links: [link('b', 'a'), link('a', 'b'), link('a', 'b', 'again')] })
    expect(parseLinksFile(text)).toEqual({ links: [link('b', 'a')] })
  })

  it('returns an empty graph and a marker for unreadable content', () => {
    for (const text of ['', '   ', 'not json', '[]', 'null', '{}', '{"links":{}}']) {
      expect(parseLinksFile(text)).toEqual({ links: [], error: 'malformed' })
    }
  })

  it('does not interpret a newer schema', () => {
    const text = JSON.stringify({ version: LINKS_VERSION + 1, links: [link('a', 'b')] })
    expect(parseLinksFile(text)).toEqual({ links: [], error: 'newer-version' })
  })

  it('rejects an unusable version value', () => {
    for (const version of [0, -1, 1.5, '1', null, true]) {
      expect(parseLinksFile(JSON.stringify({ version, links: [link('a', 'b')] }))).toEqual({
        links: [],
        error: 'malformed',
      })
    }
  })

  it('keeps usable entries when one is invalid, and says the graph is incomplete', () => {
    const text = JSON.stringify({
      version: 1,
      links: [link('a', 'b'), { from: 'a' }, 'nope', link('c', 'c'), link('c', 'd')],
    })
    expect(parseLinksFile(text)).toEqual({
      links: [link('a', 'b'), link('c', 'd')],
      error: 'malformed',
    })
  })

  it('treats an empty list as a valid empty graph', () => {
    expect(parseLinksFile('{"version":1,"links":[]}')).toEqual({ links: [] })
  })

  it('normalizes labels while reading', () => {
    const text = JSON.stringify({ version: 1, links: [{ from: ' a ', to: 'b ', label: '  hello   world ' }] })
    expect(parseLinksFile(text).links).toEqual([link('a', 'b', 'hello world')])
  })
})

describe('serializeLinksFile', () => {
  it('produces identical bytes for the same graph in any collection order', () => {
    const forward = [link('a', 'b'), link('c', 'd'), link('b', 'c', 'label')]
    const reverse = [...forward].reverse()
    expect(serializeLinksFile(forward)).toBe(serializeLinksFile(reverse))
  })

  it('is stable across repeated writes', () => {
    const text = serializeLinksFile([link('a', 'b'), link('b', 'a'), link('c', 'd', 'x')])
    expect(serializeLinksFile([link('c', 'd', 'x'), link('a', 'b')])).toBe(text)
  })

  it('ends with one newline and names the schema version', () => {
    const text = serializeLinksFile([link('a', 'b')])
    expect(text.endsWith('}\n')).toBe(true)
    expect(JSON.parse(text)).toEqual({ version: LINKS_VERSION, links: [{ from: 'a', to: 'b' }] })
  })

  it('drops self-links, invalid endpoints and duplicates before writing', () => {
    const text = serializeLinksFile([
      link('a', 'a'),
      { from: 'bad id', to: 'b' } as Link,
      link('a', 'b'),
      link('b', 'a'),
      link('a', 'c'),
    ])
    expect(parseLinksFile(text).links).toEqual([link('a', 'b'), link('a', 'c')])
  })

  it('omits an empty label instead of writing an empty string', () => {
    const payload = JSON.parse(serializeLinksFile([link('a', 'b', '')])) as { links: Array<Record<string, unknown>> }
    expect(payload.links).toEqual([{ from: 'a', to: 'b' }])
  })

  it('round-trips a canonical file byte for byte', () => {
    const text = serializeLinksFile([link('a', 'b', 'rel'), link('b', 'c')])
    expect(serializeLinksFile(parseLinksFile(text).links)).toBe(text)
  })

  it('writes an empty wall as a valid empty graph', () => {
    const text = serializeLinksFile([])
    expect(parseLinksFile(text)).toEqual({ links: [] })
  })

  it('keeps the authored direction of a pair', () => {
    const text = serializeLinksFile([link('b', 'a')])
    expect(parseLinksFile(text).links).toEqual([link('b', 'a')])
  })

  it('exports the file name the store will use', () => {
    expect(LINKS_FILE_NAME).toBe('links.json')
  })
})
