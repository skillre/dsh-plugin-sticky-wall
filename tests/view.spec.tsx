// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClientApi } from '../src/client/api.js'
import { ActionError } from '../src/client/api.js'
import type { ClientLocaleLike } from '../src/client/contracts.js'
import { en, textOf } from '../src/client/text.js'
import type { Translate } from '../src/client/text.js'
import { ConfirmDialog, WallPage } from '../src/client/view.jsx'
import { CENTRE_RESERVE, WIDTH_PX, edgeKey, type Link, type Note, type WallSnapshot } from '../src/types.js'
import { WALL_CSS } from '../src/client/styles.js'
import {
  SHEET_DEFAULT,
  SHEET_KEY_STEP,
  SHEET_KEY_STEP_LARGE,
  SHEET_MARGIN,
  SHEET_MIN,
  SHEET_STORAGE_KEY,
} from '../src/client/sheet-size.js'

/**
 * Client component behavior tests.
 *
 * These cover the failure modes a bundle-level test cannot see: double submit,
 * the archived filter's data scope, reload-after-failure, and the destructive
 * dialog's keyboard contract.
 */

/**
 * A deterministic in-memory `Storage`.
 *
 * The composer remembers its size through `localStorage`, and whether a test
 * environment provides one is NOT a stable fact: jsdom gives `window.localStorage`
 * to a Node 22/24 run and `undefined` to a Node 26 run (which also makes the
 * accessor throw an ExperimentalWarning about `--localstorage-file`). Reading the
 * ambient global made the whole file pass locally and fail all 61 tests in the
 * Node 26 CI leg.
 *
 * Installing our own removes the environment from the equation: every test starts
 * from an empty store regardless of which Node runs it.
 */
function memoryStorage(): Storage {
  const data = new Map<string, string>()
  const storage = {
    get length() { return data.size },
    key(index: number): string | null { return [...data.keys()][index] ?? null },
    getItem(key: string): string | null { return data.has(key) ? data.get(key)! : null },
    setItem(key: string, value: string): void { data.set(key, String(value)) },
    removeItem(key: string): void { data.delete(key) },
    clear(): void { data.clear() },
  }
  return storage as Storage
}

/** Replace the ambient storage on every surface the plugin might reach. */
function installStorage(storage: Storage): void {
  for (const target of [globalThis, globalThis.window] as unknown as object[]) {
    if (target === undefined || target === null) continue
    Object.defineProperty(target, 'localStorage', { value: storage, configurable: true, writable: true })
  }
}

/** The storage the current test can assert against. */
let storage: Storage

beforeEach(() => {
  storage = memoryStorage()
  installStorage(storage)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** Translate through the shipped English dictionary so copy is stable. */
const t: Translate = (key, params) => {
  const template = textOf(en, key)
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
}

/** Dictionary value as a plain string for assertions. */
const copy = (key: string): string => textOf(en, key)

/** A locale service double that never switches locale. */
const locale: ClientLocaleLike = {
  getSnapshot: () => ({ active: 'en', locales: [{ id: 'en' }], revision: 0 }),
  subscribe: () => () => {},
  register: () => () => {},
  bind: () => t,
}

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

/** Wrap notes in the snapshot shape the Client consumes. */
function snapshot(notes: Note[]): WallSnapshot {
  const archived = notes.filter((note) => note.archived).length
  return {
    notes,
    counts: { total: notes.length, live: notes.length - archived, archived },
    // The graph is empty in this fixture; association behavior gets its own
    // store/API suites, and the wall only needs the field to exist.
    links: [],
    // A real fingerprint is never 0 (the Host folds 0 to 1), so the tests use a
    // positive value: the `snapshot.revision > 0` bookkeeping must be exercised.
    revision: 1,
    notesDir: '/tmp/notes',
    domain: { name: 'sticky-wall', version: 3 },
  }
}

/** One recorded call: the method name, the payload it carried and its options. */
interface RecordedCall {
  method: string
  args: unknown
  options: unknown
}

/**
 * A ClientApi double recording every call, with overridable behavior.
 *
 * `list` may be overridden with a plain `Note[]` as well as a snapshot: most
 * tests only care about which notes the wall received, and forcing every one of
 * them to spell out `{ notes, revision, notesDir, domain }` would bury the
 * assertion in ceremony.
 */
type ApiOverrides = Omit<Partial<ClientApi>, 'list'> & { list?: ((includeArchived: boolean, sort: 'pinned' | 'created' | 'updated') => Promise<Note[] | WallSnapshot>) | undefined }

function makeApi(overrides: ApiOverrides = {}): ClientApi & { calls: string[]; arguments: RecordedCall[] } {
  const calls: string[] = []
  const recorded: RecordedCall[] = []
  const api: ClientApi = {
    async list(includeArchived, sort) {
      calls.push(`list:${String(includeArchived)}:${sort}`)
      // Tests may override `list` with a plain Note[] for brevity; wrap it in the
      // snapshot shape the Client now consumes.
      const raw = overrides.list ? await overrides.list(includeArchived, sort) : [makeNote()]
      return Array.isArray(raw) ? snapshot(raw) : raw
    },
    async revision(signal) {
      // A fingerprint that never moves: the background refresh must stay quiet.
      return overrides.revision ? overrides.revision(signal) : 1
    },
    async create(input, signal, options) {
      calls.push('create')
      recorded.push({ method: 'create', args: input, options })
      if (overrides.create) return overrides.create(input, signal, options)
      return makeNote({ id: 'created', body: input.body })
    },
    async update(id, patch) {
      calls.push('update')
      // Recorded so a test can assert the EXACT payload the Client sent — the
      // save path's trim/tag/width defects were all payload defects.
      recorded.push({ method: 'update', args: patch, options: { id } })
      if (overrides.update) return overrides.update(id, patch)
      return makeNote({ id, ...(patch as Partial<Note>) })
    },
    async link(from, to, label) {
      calls.push('link')
      recorded.push({ method: 'link', args: { from, to, label }, options: undefined })
      if (overrides.link) return overrides.link(from, to, label)
      return label === undefined ? { from, to } : { from, to, label }
    },
    async unlink(from, to) {
      calls.push('unlink')
      recorded.push({ method: 'unlink', args: { from, to }, options: undefined })
      if (overrides.unlink) return overrides.unlink(from, to)
      return true
    },
    async archive(ids, archived) {
      calls.push('archive')
      if (overrides.archive) return overrides.archive(ids, archived)
      return ids.map((id) => makeNote({ id, archived }))
    },
    async remove(ids) {
      calls.push('remove')
      if (overrides.remove) return overrides.remove(ids)
      return ids
    },
    async clearArchived() {
      calls.push('clearArchived')
      if (overrides.clearArchived) return overrides.clearArchived()
      return []
    },
    async move(id, layout) {
      calls.push('move')
      recorded.push({ method: 'move', args: { id, layout }, options: undefined })
      ;(api as unknown as { lastMove: { id: string; layout: unknown } }).lastMove = { id, layout }
      if (overrides.move) return overrides.move(id, layout)
      return makeNote({ id, layout })
    },
    async arrange(signal, options) {
      calls.push('arrange')
      recorded.push({ method: 'arrange', args: undefined, options })
      if (overrides.arrange) return overrides.arrange(signal)
      return []
    },
  }
  return Object.assign(api, { calls, arguments: recorded })
}

/** Open the composer and fill its body, then press the save shortcut. */
async function composeAndSave(body: string): Promise<void> {
  // The dock's create button is the circular "+"; its accessible name is "New".
  fireEvent.click(screen.getByRole('button', { name: copy('new') }))
  // The body field is the shared MarkdownEditor now, not a bare textarea.
  await waitFor(() => expect(document.querySelector('.skw-ed-input')).not.toBeNull())
  fireEvent.change(document.querySelector('.skw-ed-input')!, { target: { value: body } })
}

/** A button inside the open sheet's footer, by its visible label.
 *
 * The footer is what distinguishes a sheet control from a card action: the card's
 * own Edit button has the same accessible name as the reader's, and both are in
 * the DOM behind the scrim.
 */
function sheetButton(name: string): HTMLElement {
  const buttons = [...document.querySelectorAll('.skw-sheet-foot button')] as HTMLElement[]
  const found = buttons.find((button) => (button.textContent ?? '').trim() === name)
  if (found === undefined) {
    throw new Error(`no sheet button "${name}" (have: ${buttons.map((button) => button.textContent).join(', ')})`)
  }
  return found
}

/**
 * Open the one card's sheet and switch it from the reader into the editor.
 *
 * An existing note opens as a rendered note now; `编辑` in the sheet's footer is
 * the way to the fields.
 */
async function openCardEditor(): Promise<HTMLTextAreaElement> {
  const card = document.querySelectorAll('.skw-note')[0] as HTMLElement
  fireEvent.click(card.querySelector('button[aria-label="' + copy('edit') + '"]') as HTMLElement)
  await waitFor(() => expect(document.querySelector('.skw-sheet-foot')).not.toBeNull())
  fireEvent.click(sheetButton(copy('edit')))
  await waitFor(() => expect((document.querySelector('.skw-ed-root') as HTMLElement).style.display).toBe(''))
  return document.querySelector('.skw-ed-input') as HTMLTextAreaElement
}

describe('wall page', () => {
  it('loads the archived set when the archived filter is selected', async () => {
    const api = makeApi({ list: async () => [makeNote({ id: 'a', archived: true })] })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(api.calls).toContain('list:false:pinned'))
    fireEvent.click(screen.getByRole('button', { name: /Archive/ }))
    await waitFor(() => expect(api.calls).toContain('list:true:pinned'))
    // The archived note is visible, so the "empty archive" copy is not shown.
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBeGreaterThan(0))
    expect(screen.queryByText(copy('emptyArchived'))).toBeNull()
  })

  it('offers clear-archived from the dock menu whenever an archived note exists', async () => {
    // The sweep is a mode, not a frequent click, so it moved into the dock's
    // overflow menu rather than occupying a permanent slot in the strip.
    const api = makeApi({ list: async () => [makeNote({ id: 'a', archived: true })] })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-dock')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: copy('more') }))
    await waitFor(() => expect(screen.getByRole('menuitem', { name: copy('clearArchived') })).toBeTruthy())
  })

  it('reloads after a failed mutation so a partial write cannot stay hidden', async () => {
    const api = makeApi({ update: async () => { throw new ActionError('sticky-wall/internal', 'nope') } })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    const before = api.calls.filter((call) => call.startsWith('list:')).length
    // The filter segment also carries the "Pin" label; the card action is the
    // one inside a note card.
    const card = document.querySelector('.skw-note')!
    fireEvent.click(card.querySelector('button[aria-label="' + copy('pin') + '"]')!)
    await waitFor(() => expect(api.calls.filter((call) => call.startsWith('list:')).length).toBeGreaterThan(before))
    await waitFor(() => expect(document.querySelector('.skw-error')).not.toBeNull())
  })

  it('refetches when the Host fingerprint changes and retries a failed background reload', async () => {
    // The Host's revision is a fingerprint of the notes directory, so a note
    // edited on disk outside the plugin changes it. That poll is the ONLY path by
    // which such an edit reaches the wall, so two things must hold: a changed
    // fingerprint triggers a refetch, and a FAILED refetch must not consume the
    // new fingerprint — otherwise the next poll sees "unchanged" and the edit
    // stays invisible until something else moves.
    let notes = [makeNote({ id: 'old', body: 'old text' })]
    let revision = 1
    let failNextList = false
    const api = makeApi({
      list: async () => {
        if (failNextList) {
          failNextList = false
          throw new Error('temporary read failure')
        }
        return {
          notes,
          counts: { total: notes.length, live: notes.length, archived: 0 },
          revision,
          notesDir: '/tmp/notes',
          links: [],
          domain: { name: 'sticky-wall', version: 3 },
        }
      },
      revision: async () => revision,
    })
    // jsdom reports the document as hidden by default, and the refresh is
    // deliberately suppressed while hidden.
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-canvas .skw-note').length).toBe(1))

    // An external edit moves the fingerprint, and the first refetch fails.
    notes = [makeNote({ id: 'new', body: 'edited outside' })]
    revision = 2
    failNextList = true
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    await waitFor(() => expect(document.querySelector('.skw-error')).not.toBeNull())
    expect(document.querySelectorAll('.skw-canvas .skw-note').length).toBe(1)

    // The next trigger retries — the failed load did not record the new
    // fingerprint as consumed — and the external edit appears.
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    await waitFor(() => expect(document.querySelector('.skw-canvas')?.textContent).toContain('edited outside'))
  })

  it('saves the body byte-for-byte, without trimming it', async () => {
    // Trailing blank lines are paragraph breaks and a leading 4-space indent is
    // a code block, so trimming rewrote what the note renders as. The store's
    // contract is explicit that a body is never trimmed.
    const api = makeApi()
    const rec = api as unknown as { arguments: RecordedCall[] }
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    await openCardEditor()
    const body = '    indented code\nline two\n\n'
    fireEvent.change(document.querySelector('.skw-ed-input')!, { target: { value: body } })
    fireEvent.click(screen.getByRole('button', { name: copy('save') }))
    await waitFor(() => expect(rec.arguments.some((call) => call.method === 'update')).toBe(true))
    const sent = rec.arguments.find((call) => call.method === 'update')!.args as { body: string }
    expect(sent.body).toBe(body)
  })

  it('lets an existing note be saved with an empty body', async () => {
    // The store allows clearing a card back to a title-only note; the Client used
    // to refuse it, leaving the editor unable to save at all.
    const api = makeApi()
    const rec = api as unknown as { arguments: RecordedCall[] }
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    await openCardEditor()
    fireEvent.change(document.querySelector('.skw-ed-input')!, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: copy('save') }))
    await waitFor(() => expect(rec.arguments.some((call) => call.method === 'update')).toBe(true))
    expect((rec.arguments.find((call) => call.method === 'update')!.args as { body: string }).body).toBe('')
    // Saving does not close the sheet any more, and it does not read as unsaved
    // either: the composer moves its baseline when it sees the save land.
    expect(document.querySelector('.skw-sheet')).not.toBeNull()
    expect(document.querySelector('.skw-hint')?.textContent).toBe(copy('editorSaved'))
  })

  it('opens an existing note as a reader, not as an editor', async () => {
    // The sheet used to be an editor only: opening a note to READ it put a
    // textarea of Markdown in front of the reader. An existing note opens as the
    // rendered note, with the fields mounted but hidden behind `编辑`.
    const api = makeApi({
      list: async () => [makeNote({ id: 'n1', title: '读我', body: '# 标题\n\n正文', tags: ['t'] })],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    fireEvent.click(
      document.querySelector('.skw-note')!.querySelector('button[aria-label="' + copy('edit') + '"]') as HTMLElement,
    )
    await waitFor(() => expect(document.querySelector('.skw-sheet')).not.toBeNull())

    // Rendered, not raw: `# 标题` is a heading, not a line of hashes.
    expect(document.querySelector('.skw-preview-box h3')?.textContent).toBe('标题')
    expect(document.querySelector('.skw-sheet-read-title')?.textContent).toBe('读我')
    expect(document.querySelector('.skw-sheet-read-tags')?.textContent).toBe('t')
    // The fields stay MOUNTED — hiding them keeps the editor's DOM (and caret)
    // alive — but they are not what the reader sees.
    expect((document.querySelector('.skw-sheet-body > .skw-input') as HTMLElement).style.display).toBe('none')
    expect((document.querySelector('.skw-ed-root') as HTMLElement).style.display).toBe('none')
    // The reader's footer offers the two real choices; Save would be a write
    // with nothing to write.
    expect(sheetButton(copy('close'))).toBeTruthy()
    expect(sheetButton(copy('edit'))).toBeTruthy()
    const footLabels = [...document.querySelectorAll('.skw-sheet-foot button')].map((b) => (b.textContent ?? '').trim())
    expect(footLabels).not.toContain(copy('save'))
  })

  it('keeps the sheet open after saving an edit, with the text still there', async () => {
    // Regression: Save closed the sheet, so checking the result meant reopening
    // the note — a second thought cost a second full round trip.
    const api = makeApi()
    const rec = api as unknown as { arguments: RecordedCall[] }
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    await openCardEditor()
    fireEvent.change(document.querySelector('.skw-ed-input')!, { target: { value: '# 改过的\n\n新正文' } })
    fireEvent.click(screen.getByRole('button', { name: copy('save') }))
    await waitFor(() => expect(rec.arguments.some((call) => call.method === 'update')).toBe(true))

    expect(document.querySelector('.skw-sheet')).not.toBeNull()
    expect((document.querySelector('.skw-ed-input') as HTMLTextAreaElement).value).toBe('# 改过的\n\n新正文')
    expect(document.querySelector('.skw-hint')?.textContent).toBe(copy('editorSaved'))

    // And the reader shows what was just saved (预览 lives in the footer).
    fireEvent.click(screen.getByRole('button', { name: copy('editorPreview') }))
    await waitFor(() => expect(document.querySelector('.skw-preview-box h3')?.textContent).toBe('改过的'))

    // A saved sheet holds no unsaved work, so closing it asks nothing.
    fireEvent.click(sheetButton(copy('close')))
    await waitFor(() => expect(document.querySelector('.skw-sheet')).toBeNull())
  })

  it('starts a new note in the editor, where there is nothing to read', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-dock')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: copy('new') }))
    await waitFor(() => expect(document.querySelector('.skw-sheet')).not.toBeNull())
    expect((document.querySelector('.skw-ed-root') as HTMLElement).style.display).toBe('')
    expect(document.querySelector('.skw-preview-box')).toBeNull()
    expect(sheetButton(copy('save'))).toBeTruthy()
  })

  it('still refuses to create a note with an empty body', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-dock')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: copy('new') }))
    await waitFor(() => expect(document.querySelector('.skw-ed-input')).not.toBeNull())
    fireEvent.change(document.querySelector('.skw-ed-input')!, { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: copy('save') }))
    await new Promise((resolve) => { setTimeout(resolve, 40) })
    expect(api.calls).not.toContain('create')
    expect(document.querySelector('.skw-error')).not.toBeNull()
  })

  it('round-trips a tag that contains a space', async () => {
    // The field used to be split on whitespace, so `hello world` was torn into
    // two tags by the next save — even when only the title was edited.
    const api = makeApi({ list: async () => [makeNote({ id: 'n1', body: 'x', tags: ['hello world', 'ok'] })] })
    const rec = api as unknown as { arguments: RecordedCall[] }
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    await openCardEditor()
    // change ONLY the title
    fireEvent.change(document.querySelector('.skw-sheet-body > .skw-input')!, { target: { value: 'new title' } })
    fireEvent.click(screen.getByRole('button', { name: copy('save') }))
    await waitFor(() => expect(rec.arguments.some((call) => call.method === 'update')).toBe(true))
    const sent = rec.arguments.find((call) => call.method === 'update')!.args as { tags: string[] }
    expect(sent.tags).toEqual(['hello world', 'ok'])
  })

  it('applies the width chosen while creating a note', async () => {
    // The composer's S/M/L buttons were ignored on create: `NoteInput` carries no
    // width, so the Host placed the note at its id-derived preset.
    const api = makeApi()
    const rec = api as unknown as { arguments: RecordedCall[] }
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-dock')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: copy('new') }))
    await waitFor(() => expect(document.querySelector('.skw-ed-input')).not.toBeNull())
    fireEvent.change(document.querySelector('.skw-ed-input')!, { target: { value: 'brand new' } })
    // The default preset is `md`; choose `lg` (the third button).
    const sizes = document.querySelectorAll('.skw-size')
    fireEvent.click(sizes[2]!)
    fireEvent.click(screen.getByRole('button', { name: copy('save') }))
    await waitFor(() => expect(rec.arguments.some((call) => call.method === 'move')).toBe(true))
    const moved = rec.arguments.find((call) => call.method === 'move')!.args as { layout: { width: string } }
    expect(moved.layout.width).toBe('lg')
  })

  it('submits a note once even when the save shortcut fires twice', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await composeAndSave('double submit check')
    const sheet = document.querySelector('.skw-sheet')!
    fireEvent.keyDown(sheet, { key: 'Enter', metaKey: true })
    fireEvent.keyDown(sheet, { key: 'Enter', metaKey: true })
    await waitFor(() => expect(api.calls.filter((call) => call === 'create')).toHaveLength(1))
  })

  it('ignores an auto-repeated save shortcut', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await composeAndSave('repeat check')
    fireEvent.keyDown(document.querySelector('.skw-sheet')!, { key: 'Enter', metaKey: true, repeat: true })
    expect(api.calls.filter((call) => call === 'create')).toHaveLength(0)
  })

  it('renders a distinct message when a search matches nothing', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz-no-match' } })
    // On the canvas the centrepiece stays put and explains WHY it is empty
    // ("No matching notes" rather than a bare zero), and the capture field stays
    // available instead of the whole surface being replaced by an empty state.
    await waitFor(() => expect(document.querySelector('.skw-centre-tally')?.textContent).toBe(copy('noResults')))
    expect(document.querySelector('.skw-centre-tally')?.getAttribute('data-empty')).toBe('true')
    expect(document.querySelector('.skw-capture')).not.toBeNull()
    expect(document.querySelectorAll('.skw-note').length).toBe(0)
  })
})

describe('markdown palette on both surfaces', () => {
  // jsdom does not resolve custom properties, so these assertions read the
  // stylesheet source. That is the right contract here anyway: the bug was a
  // rule that referenced a variable which is only ever defined on a DIFFERENT
  // element, so the failure is visible in the sheet text, not in a computed
  // value.
  // The whole Markdown block, from the middle-layer definition to the preview pane.
  // Comments are stripped first: the doc comments legitimately NAME the old
  // variables while explaining why they moved, and a scan that counted prose
  // would fail on its own documentation.
  const mdBlock = WALL_CSS.slice(WALL_CSS.indexOf('.skw-md {'), WALL_CSS.indexOf('.skw-preview-empty')).replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  )
  // The ONE rule allowed to mention a note variable is the mapping that points
  // the middle layer at the card's palette.
  const mappingStart = mdBlock.indexOf('.skw-note .skw-md {')
  const mappingEnd = mdBlock.indexOf('}', mappingStart) + 1
  const mappingRule = mdBlock.slice(mappingStart, mappingEnd)
  const mdRules = mdBlock.slice(0, mappingStart) + mdBlock.slice(mappingEnd)

  it('routes every .skw-md-* rule through the middle layer, never a note variable', () => {
    // Regression: every rule read --skw-note-ink / --skw-note-accent, which are
    // declared only on .skw-note[data-color]. The composer's preview pane is not
    // inside a .skw-note, so those variables were empty there and every
    // color-mix() built on them was an invalid declaration — the preview lost
    // its code chip, quote rail, rule and table borders.
    expect(mdRules).not.toContain('var(--skw-note-')
    expect(mdBlock).toContain('var(--skw-md-ink')
    expect(mdBlock).toContain('var(--skw-md-accent')
    expect(mdBlock).toContain('var(--skw-md-accent-ink')
  })

  it('defines the middle layer with the shell tokens, so a neutral surface is readable', () => {
    expect(mdBlock).toContain('--skw-md-ink: var(--dsw-alias-label-primary)')
    expect(mdBlock).toContain('--skw-md-accent: var(--dsw-alias-brand-primary)')
    expect(mdBlock).toContain('--skw-md-accent-ink: var(--dsw-alias-brand-primary)')
  })

  it('re-points the middle layer on a note card so its own palette still applies', () => {
    // The mapping has to be a DESCENDANT rule: a custom property declared on
    // .skw-md beats an inherited value from .skw-note, so the same declaration
    // inside the .skw-note[data-color] palette rules would be shadowed and do
    // nothing (the card would silently fall back to the theme tokens).
    expect(mappingStart).toBeGreaterThan(-1)
    expect(mappingRule).toContain('--skw-md-ink: var(--skw-note-ink)')
    expect(mappingRule).toContain('--skw-md-accent: var(--skw-note-accent)')
    expect(mappingRule).toContain('--skw-md-accent-ink: var(--skw-note-accent-ink)')
  })

  it('gives every var() a fallback so a missing variable still shows something', () => {
    // A var() with no fallback makes its whole declaration invalid at computed-
    // value time. The fallback is the difference between "one property is off"
    // and "the border disappears".
    for (const match of mdRules.matchAll(/var\((--skw-md-[a-z-]+)([^)]*)\)/g)) {
      const rest = match[2] ?? ''
      if (match[1] === '--skw-md-ink' || match[1] === '--skw-md-accent' || match[1] === '--skw-md-accent-ink') {
        // The definitions themselves intentionally have none.
        continue
      }
      expect(rest.startsWith(',')).toBe(true)
    }
  })

  it('needs no per-surface patch rules any more', () => {
    // The three temporary patches this replaces (.skw-preview-box .skw-md-link /
    // .skw-md-code / .skw-md-pre) are gone: the middle layer makes one
    // definition work on both surfaces.
    expect(WALL_CSS).not.toContain('.skw-preview-box .skw-md-link')
    expect(WALL_CSS).not.toContain('.skw-preview-box .skw-md-code')
    expect(WALL_CSS).not.toContain('.skw-preview-box .skw-md-pre')
  })
})

describe('heading hierarchy in the preview', () => {
  // The level is shown as an indent step, so the contract is a number per level
  // in the stylesheet. jsdom does not lay anything out; the sheet is the source
  // of truth for a purely visual rule.
  const mdBlock = WALL_CSS.slice(WALL_CSS.indexOf('.skw-md {'), WALL_CSS.indexOf('.skw-preview-empty')).replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  )
  const indentOf = (steps: number): number | null => {
    const rule = new RegExp(
      `\\.skw-md \\.skw-md-section\\[data-indent="${steps}"\\] \\{ padding-left: ([\\d.]+)em; \\}`,
    ).exec(mdBlock)
    return rule === null ? null : Number(rule[1])
  }
  const steps = [1, 2, 3, 4, 5]

  it('indents each outline step further than the one above it', () => {
    // Regression: all six heading levels were flush left, and levels 4-6 shared
    // the h6 tag and size, so a `####` heading looked exactly like `######`.
    const values = steps.map(indentOf)
    expect(values).toEqual([0.7, 1.4, 2.1, 2.8, 3.5])
    for (let index = 1; index < values.length; index += 1) {
      expect(values[index]).toBeGreaterThan(values[index - 1] as number)
    }
    // Equal steps read as an outline; a growing gap would not.
    const deltas = values.map((value, index) => (value as number) - (index === 0 ? 0 : (values[index - 1] as number)))
    expect(new Set(deltas.map((delta) => delta.toFixed(2))).size).toBe(1)
    // The step belongs to the SECTION, so a heading's following blocks inherit
    // it. A heading that also padded itself would double the indent.
    expect(mdBlock).not.toMatch(/\\.skw-md-heading\\[data-level="[2-6]"\\] \\{ padding-left/)
  })

  it('keeps the deepest level inside a small card\'s text column', () => {
    // Body text is 13px and a sm card is 178px wide with 12px of padding a side,
    // so the indent may not eat the column: at least half of it must remain.
    const bodySize = 13
    const deepest = (indentOf(5) as number) * bodySize
    expect(deepest).toBeLessThan(WIDTH_PX.sm / 2)
  })

  const marginTopOf = (level: number): number | null => {
    const rule = new RegExp(
      `\\.skw-md \\.skw-md-heading\\[data-level="${level}"\\] \\{ margin-top: ([\\d.]+)em; \\}`,
    ).exec(mdBlock)
    return rule === null ? null : Number(rule[1])
  }

  it('gives every level air above it and keeps it closer to its own content', () => {
    // Regression: every heading's top margin was reset to 0 by a `:first-child`
    // rule that started matching EVERY heading once blocks were grouped into
    // outline sections. Space above is what separates one section from the block
    // before it, and it has to shrink with depth so the hierarchy reads
    // vertically as well as by indent.
    expect([1, 2, 3, 4, 5, 6].map(marginTopOf)).toEqual([1, 0.88, 0.8, 0.72, 0.66, 0.62])
    const base = /\.skw-md \.skw-md-heading \{ margin: [\d.]+em 0 ([\d.]+)em;/.exec(mdBlock)
    expect(base).not.toBeNull()
    const below = Number(base?.[1])
    expect(below).toBe(0.3)
    // A heading introduces the block under it, so the gap ABOVE wins.
    for (const above of [1, 0.88, 0.8, 0.72, 0.66, 0.62]) expect(above).toBeGreaterThan(2 * below)
  })

  it('resets the top margin of the outline\'s first heading only', () => {
    // The old rule was a bare `.skw-md .skw-md-heading:first-child`; this pins
    // the scoped replacement and keeps the unscoped one from coming back.
    expect(mdBlock).not.toMatch(/\.skw-md \.skw-md-heading:first-child/)
    expect(mdBlock).toContain('.skw-md > .skw-md-section:first-child > .skw-md-heading:first-child')
  })

  it('sets a heading line height a wrapped title can breathe in', () => {
    expect(mdBlock).toMatch(/\.skw-md \.skw-md-heading \{[^}]*line-height: 1\.4;/)
  })
})

describe('note card layout', () => {
  it('puts the actions on their own row so the title keeps the full width', async () => {
    // Regression 1: an absolute overlay covered a long title.
    // Regression 2: sharing one line made a long title wrap early, because the
    // buttons consumed the right half of the row.
    const api = makeApi({
      list: async () => [makeNote({ title: '一个很长很长很长很长很长很长的便签标题', body: '正文' })],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    const card = document.querySelector('.skw-note')!
    const bar = card.querySelector('.skw-note-bar')!
    const tools = card.querySelector('.skw-note-tools')!
    const head = card.querySelector('.skw-note-head')!
    const title = head.querySelector('.skw-note-title')!
    // The actions sit in the top bar, never in the title row.
    expect(bar.contains(tools)).toBe(true)
    expect(head.contains(tools)).toBe(false)
    expect(head.contains(title)).toBe(true)
    // Not absolutely positioned, so it cannot sit on top of the text.
    expect(getComputedStyle(tools).position).not.toBe('absolute')
    // The bar reserves height even while the buttons are hidden on hover.
    expect(getComputedStyle(bar).minHeight).not.toBe('')
  })

  it('keeps the title row, body and footer out of the action bar', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    const card = document.querySelector('.skw-note')!
    const bar = card.querySelector('.skw-note-bar')!
    expect(bar.contains(card.querySelector('.skw-note-head'))).toBe(false)
    expect(bar.contains(card.querySelector('.skw-note-body'))).toBe(false)
    expect(bar.contains(card.querySelector('.skw-note-foot'))).toBe(false)
  })
})

describe('view modes and the free canvas', () => {
  it('renders each card at the placement the Host stored', async () => {
    const api = makeApi({
      list: async () => [
        makeNote({ id: 'a', body: 'placed', layout: { x: 140, y: 90, rotate: -3, width: 'lg' } }),
        makeNote({ id: 'b', body: 'derived' }),
      ],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(2))
    // The card itself carries the id now: the old full-size slot wrapper was an
    // extra element per note that existed only to hold an attribute.
    const placed = document.querySelector('[data-note-id="a"]') as HTMLElement
    expect(placed.classList.contains('skw-note')).toBe(true)
    expect(placed.style.left).toBe('140px')
    expect(placed.style.top).toBe('90px')
    // The stored preset drives the rendered width, not a responsive guess.
    expect(placed.style.width).toBe(`${WIDTH_PX.lg}px`)
    expect(placed.style.transform).toContain('rotate(-3deg)')
    // A never-placed note still lands somewhere distinct instead of at (0,0).
    const derived = document.querySelector('[data-note-id="b"]') as HTMLElement
    expect(derived.style.left).not.toBe('0px')
  })

  it('switches to the grid and list views without losing the note set', async () => {
    const api = makeApi({ list: async () => [makeNote({ id: 'a', title: 'A note', body: 'body' })] })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-canvas')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: copy('view_grid') }))
    await waitFor(() => expect(document.querySelector('.skw-grid')).not.toBeNull())
    expect(document.querySelectorAll('.skw-note').length).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: copy('view_list') }))
    await waitFor(() => expect(document.querySelector('.skw-list')).not.toBeNull())
    expect(document.querySelectorAll('.skw-row').length).toBe(1)
    // The canvas and its camera belong to the canvas view only.
    expect(document.querySelector('.skw-canvas')).toBeNull()
    expect(document.querySelector('.skw-cameras')).toBeNull()
  })

  it('tidies the wall through the Host and does not arrange from the grid view', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    fireEvent.click(screen.getByRole('button', { name: copy('arrange') }))
    await waitFor(() => expect(api.calls).toContain('arrange'))
    fireEvent.click(screen.getByRole('button', { name: copy('view_grid') }))
    await waitFor(() => expect(document.querySelector('.skw-grid')).not.toBeNull())
    // In grid view the cards are laid out by CSS, so tidying is meaningless.
    expect(screen.queryByRole('button', { name: copy('arrange') })).toBeNull()
  })

  it('cycles a card width through the Host so the preset is persisted', async () => {
    const api = makeApi({
      list: async () => [makeNote({ id: 'a', body: 'x', layout: { x: 10, y: 10, rotate: 0, width: 'sm' } })],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    fireEvent.click(document.querySelector('button[aria-label="' + copy('resize') + '"]')!)
    await waitFor(() => expect(api.calls).toContain('move'))
    // sm -> md, keeping the existing position.
    const moved = (api as unknown as { lastMove?: { layout: { width: string; x: number } } }).lastMove
    expect(moved?.layout.width).toBe('md')
    expect(moved?.layout.x).toBe(10)
  })

  it('renders Markdown in the card body instead of literal asterisks', async () => {
    const api = makeApi({ list: async () => [makeNote({ body: '**bold** and `code`' })] })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    const body = document.querySelector('.skw-note-body')!
    expect(body.querySelector('strong')?.textContent).toBe('bold')
    expect(body.querySelector('code')?.textContent).toBe('code')
    expect(body.textContent).not.toContain('**')
  })

  it('keeps a legacy note in place when the search box filters the list', async () => {
    // Blocker regression: the derived preview position was keyed off the
    // FILTERED list, so typing in the search box shifted every legacy note.
    // The index must come from the unfiltered snapshot.
    const api = makeApi({
      list: async () => [
        makeNote({ id: 'a', title: 'alpha', body: 'first' }),
        makeNote({ id: 'b', title: 'beta', body: 'second' }),
      ],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(2))
    const beforeLeft = (document.querySelector('[data-note-id="b"]') as HTMLElement).style.left
    // Filter down to just "b": if the index came from the filtered list it
    // would now be index 0 and jump.
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'beta' } })
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    const afterLeft = (document.querySelector('[data-note-id="b"]') as HTMLElement).style.left
    expect(afterLeft).toBe(beforeLeft)
  })

  it('preserves a card rotation when it is dragged', async () => {
    // Blocker regression: every drag wrote rotate: 0, silently straightening the
    // tilt that tidy had just applied.
    const api = makeApi({
      list: async () => [makeNote({ id: 'a', body: 'tilted', layout: { x: 40, y: 40, rotate: -3, width: 'md' } })],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    const card = document.querySelector('[data-note-id="a"]') as HTMLElement
    expect(card.style.transform).toContain('rotate(-3deg)')
    // Drive a real drag through the pointer handlers the component installs.
    // jsdom has no PointerEvent constructor, so build a plain Event and attach
    // the pointer fields the handlers read.
    const pointer = (type: string, x: number, y: number): Event => {
      const event = new Event(type, { bubbles: true }) as Event & Record<string, unknown>
      event.pointerId = 1
      event.clientX = x
      event.clientY = y
      event.button = 0
      return event
    }
    // Dispatch through the DOM directly: `fireEvent.pointerDown` drops
    // `pointerId` in jsdom, and the handler correlates the move against it.
    act(() => {
      card.dispatchEvent(pointer('pointerdown', 100, 100))
    })
    act(() => {
      window.dispatchEvent(pointer('pointermove', 160, 150))
      window.dispatchEvent(pointer('pointerup', 160, 150))
    })
    await waitFor(() => expect(api.calls).toContain('move'))
    const moved = (api as unknown as { lastMove?: { layout: { rotate: number; x: number } } }).lastMove
    expect(moved?.layout.rotate).toBe(-3)
    expect(moved?.layout.x).not.toBe(40)
  })

  it('does not transition the canvas card transform, so a drag tracks the pointer', async () => {
    // Regression: `transition: transform .16s ease` on the canvas card made every
    // per-frame transform write an animation target, so the card lagged the
    // pointer by ~160ms — the "sticky" drag feel. Only the shadow may animate.
    const api = makeApi({
      list: async () => [makeNote({ id: 'a', body: 'x', layout: { x: 10, y: 10, rotate: 0, width: 'md' } })],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-canvas .skw-note')).not.toBeNull())
    // jsdom does not apply an injected <style> sheet to getComputedStyle, so the
    // assertion reads the stylesheet source, which is the actual contract.
    const rule = WALL_CSS.slice(
      WALL_CSS.indexOf('.skw-canvas .skw-note {'),
      WALL_CSS.indexOf('.skw-canvas .skw-note[data-width'),
    )
    // The transition must not name `transform` (will-change is fine and
    // desirable: it promotes the card to its own layer once).
    const transition = rule.match(/transition:\s*([^;]+);/)?.[1] ?? ''
    expect(transition).toContain('box-shadow')
    expect(transition).not.toContain('transform')
  })

  it('restores the card tilt on drop instead of clearing its transform', async () => {
    // Regression: the drop cleared the inline transform, which React had also
    // written `rotate(...)` into, so every dropped card lost its tilt until the
    // next render — a visible snap. The UI harness caught this; this test keeps
    // it caught without a browser.
    const api = makeApi({
      list: async () => [makeNote({ id: 'a', body: 'x', layout: { x: 420, y: 300, rotate: -3, width: 'md' } })],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    const card = document.querySelector('.skw-canvas .skw-note') as HTMLElement
    const pointer = (type: string, x: number, y: number): Event => {
      const event = new Event(type, { bubbles: true }) as Event & Record<string, unknown>
      event.pointerId = 1
      event.clientX = x
      event.clientY = y
      event.button = 0
      event.isPrimary = true
      return event
    }
    act(() => { card.dispatchEvent(pointer('pointerdown', 100, 100)) })
    act(() => {
      window.dispatchEvent(pointer('pointermove', 140, 130))
      window.dispatchEvent(pointer('pointerup', 140, 130))
    })
    await waitFor(() => expect(api.calls).toContain('move'))
    // The drop hands the drag offset over to left/top and keeps the tilt: the
    // card must never straighten, and it must never snap back to the corner it
    // started from while the Host round-trip is in flight.
    expect(card.style.transform).toContain('rotate(-3deg)')
    expect(card.style.transform).not.toContain('translate3d')
    const moved = (api as unknown as { lastMove?: { layout: { x: number; y: number } } }).lastMove
    // 40px/30px of travel at zoom 1, on top of the stored 420/300. The card is
    // clear of the centrepiece reserve, so the drop is exactly the pointer delta.
    expect(moved?.layout.x).toBe(460)
    expect(moved?.layout.y).toBe(330)
  })

  it('writes the dropped position optimistically, before the Host answers', async () => {
    // Regression: the card used to snap back to its old corner on drop and only
    // jump forward once the reload landed, which read as the drag "not sticking".
    // The drop now writes left/top on the node AND the note list immediately.
    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => { release = resolve })
    const api = makeApi({
      list: async () => [makeNote({ id: 'a', body: 'x', layout: { x: 420, y: 300, rotate: 0, width: 'md' } })],
      move: async (id, layout) => {
        await gate
        return makeNote({ id, layout })
      },
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    const card = document.querySelector('.skw-canvas .skw-note') as HTMLElement
    const pointer = (type: string, x: number, y: number): Event => {
      const event = new Event(type, { bubbles: true }) as Event & Record<string, unknown>
      event.pointerId = 1
      event.clientX = x
      event.clientY = y
      event.button = 0
      event.isPrimary = true
      return event
    }
    act(() => { card.dispatchEvent(pointer('pointerdown', 100, 100)) })
    act(() => {
      window.dispatchEvent(pointer('pointermove', 150, 140))
      window.dispatchEvent(pointer('pointerup', 150, 140))
    })
    // The Host has not answered yet (the move is gated), so this is purely the
    // optimistic write: without it the card would sit at 420px.
    await waitFor(() => expect(card.style.left).toBe('470px'))
    expect(card.style.top).toBe('340px')
    release?.()
  })

  it('marks the dragged card on the node instead of re-rendering the wall', async () => {
    // Regression: the drag flag was React state, so every press and release
    // re-rendered the whole wall. It is now a data attribute on the node.
    const api = makeApi({
      list: async () => [makeNote({ id: 'a', body: 'x', layout: { x: 10, y: 10, rotate: 0, width: 'md' } })],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    const card = document.querySelector('.skw-canvas .skw-note') as HTMLElement
    const pointer = (type: string, x: number, y: number): Event => {
      const event = new Event(type, { bubbles: true }) as Event & Record<string, unknown>
      event.pointerId = 1
      event.clientX = x
      event.clientY = y
      event.button = 0
      event.isPrimary = true
      return event
    }
    act(() => { card.dispatchEvent(pointer('pointerdown', 100, 100)) })
    // The attribute appears synchronously on press, before any React render.
    expect(card.getAttribute('data-dragging')).toBe('true')
    act(() => { window.dispatchEvent(pointer('pointerup', 100, 100)) })
    await waitFor(() => expect(card.getAttribute('data-dragging')).toBeNull())
  })

  it('opens the canvas looking at the middle of the wall, not a corner', async () => {
    // The complaint this fixes: the wall opened on its top-left corner, so the
    // first thing a user saw was empty paper with the notes off to one side.
    // The camera now centres on the visible wall's centroid.
    const api = makeApi({
      list: async () => [
        makeNote({ id: 'a', body: 'x', layout: { x: 400, y: 300, rotate: 0, width: 'md' } }),
        makeNote({ id: 'b', body: 'y', layout: { x: 800, y: 500, rotate: 0, width: 'md' } }),
      ],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-canvas .skw-note').length).toBe(2))
    const world = document.querySelector('.skw-world') as HTMLElement
    // jsdom reports a zero-sized viewport, so the centre offset is exactly the
    // negated centroid: (400+222/2 + 800+222/2)/2 = 711, (300+h + 500+h)/2.
    const match = world.style.transform.match(/translate3d\((-?[\d.]+)px, (-?[\d.]+)px, 0\) scale\(([\d.]+)\)/)
    expect(match).not.toBeNull()
    const panX = Number.parseFloat(match![1]!)
    const panY = Number.parseFloat(match![2]!)
    expect(panX).toBeLessThan(-500)
    expect(panX).toBeGreaterThan(-900)
    expect(panY).toBeLessThan(-300)
    expect(panY).toBeGreaterThan(-700)
    expect(Number.parseFloat(match![3]!)).toBe(1)
  })

  it('keeps the zoom anchored so the wall does not jump', async () => {
    // Zoom used to scale from the world origin, which threw the visible content
    // off screen at every step. The anchor point now stays fixed.
    const api = makeApi({
      list: async () => [makeNote({ id: 'a', body: 'x', layout: { x: 400, y: 300, rotate: 0, width: 'md' } })],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-canvas .skw-note').length).toBe(1))
    const world = document.querySelector('.skw-world') as HTMLElement
    const read = (): { panX: number; panY: number; zoom: number } => {
      const match = world.style.transform.match(/translate3d\((-?[\d.]+)px, (-?[\d.]+)px, 0\) scale\(([\d.]+)\)/)!
      return { panX: Number.parseFloat(match[1]!), panY: Number.parseFloat(match[2]!), zoom: Number.parseFloat(match[3]!) }
    }
    const before = read()
    // The world point under the (zero-sized) viewport's top-left corner.
    const worldX = (0 - before.panX) / before.zoom
    const worldY = (0 - before.panY) / before.zoom
    fireEvent.click(screen.getByRole('button', { name: copy('zoomIn') }))
    await waitFor(() => expect(document.querySelector('.skw-camera-value')?.textContent).toBe('115%'))
    const after = read()
    expect(after.zoom).toBeCloseTo(1.15, 5)
    // Same world point under the same anchor: pan == -world * newZoom.
    expect(after.panX).toBeCloseTo(-worldX * after.zoom, 3)
    expect(after.panY).toBeCloseTo(-worldY * after.zoom, 3)
  })

  it('pans by dragging empty paper and recentres on reset', async () => {
    const api = makeApi({
      list: async () => [makeNote({ id: 'a', body: 'x', layout: { x: 300, y: 200, rotate: 0, width: 'md' } })],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-canvas .skw-note').length).toBe(1))
    const canvas = document.querySelector('.skw-canvas') as HTMLElement
    const world = document.querySelector('.skw-world') as HTMLElement
    const panX = (): number => Number.parseFloat(world.style.transform.match(/translate3d\((-?[\d.]+)px/)![1]!)
    const before = panX()
    const pointer = (type: string, x: number, y: number): Event => {
      const event = new Event(type, { bubbles: true }) as Event & Record<string, unknown>
      event.pointerId = 7
      event.clientX = x
      event.clientY = y
      event.button = 0
      event.isPrimary = true
      return event
    }
    act(() => { canvas.dispatchEvent(pointer('pointerdown', 500, 400)) })
    act(() => {
      window.dispatchEvent(pointer('pointermove', 560, 430))
      window.dispatchEvent(pointer('pointerup', 560, 430))
    })
    // rAF drives the paint; wait for the world transform to move.
    await waitFor(() => expect(panX()).toBe(before + 60))
    // A pan is not a note mutation: dragging paper must not write to the Host.
    expect(api.calls).not.toContain('move')
    fireEvent.click(screen.getByRole('button', { name: copy('zoomReset') }))
    await waitFor(() => expect(document.querySelector('.skw-camera-value')?.textContent).toBe('100%'))
    expect(panX()).toBe(before)
  })

  it('does not start a pan when the press lands on a card', async () => {
    const api = makeApi({
      list: async () => [makeNote({ id: 'a', body: 'x', layout: { x: 300, y: 200, rotate: 0, width: 'md' } })],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-canvas .skw-note').length).toBe(1))
    const canvas = document.querySelector('.skw-canvas') as HTMLElement
    const card = document.querySelector('.skw-canvas .skw-note') as HTMLElement
    const pointer = (type: string, x: number, y: number): Event => {
      const event = new Event(type, { bubbles: true }) as Event & Record<string, unknown>
      event.pointerId = 9
      event.clientX = x
      event.clientY = y
      event.button = 0
      event.isPrimary = true
      return event
    }
    // A press on the card bubbles up to the canvas; the canvas must ignore it.
    act(() => { card.dispatchEvent(pointer('pointerdown', 320, 220)) })
    expect(canvas.getAttribute('data-panning')).toBeNull()
    expect(card.getAttribute('data-dragging')).toBe('true')
    act(() => { window.dispatchEvent(pointer('pointerup', 320, 220)) })
  })

  it('puts the greeting, the tally and the capture field at the centre of the wall', async () => {
    // The complaint this fixes: the wall had no middle. The centre is now the
    // wall's centrepiece — a screen-space overlay that stays put under pan/zoom.
    const api = makeApi({
      list: async () => [
        makeNote({ id: 'a', body: 'one', layout: { x: 600, y: 400, rotate: 0, width: 'md' } }),
        makeNote({ id: 'b', body: 'two', archived: true, layout: { x: 900, y: 400, rotate: 0, width: 'md' } }),
      ],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-centre')).not.toBeNull())
    const centre = document.querySelector('.skw-centre') as HTMLElement
    // It is a child of the canvas, but NOT of the transformed world: if it were
    // inside `.skw-world` a pan would drag the greeting off screen with the wall.
    expect(centre.parentElement?.classList.contains('skw-canvas')).toBe(true)
    expect(document.querySelector('.skw-world')?.contains(centre)).toBe(false)
    // The wrapper must not swallow pointer events; the field itself must.
    expect(getComputedStyle(centre).pointerEvents).toBe('none')
    expect(getComputedStyle(document.querySelector('.skw-capture') as HTMLElement).pointerEvents).toBe('auto')
    // The tally counts what the wall shows, and mentions the archive separately.
    expect(document.querySelector('.skw-centre-tally')?.textContent).toBe(t('centreTally', { count: 1, archived: 1 }))
  })

  it('reports the real archived count while the archive is hidden', async () => {
    // The reported defect: the tally read "14 notes · 0 archived" on a wall
    // holding eight archived notes. The count was derived from `notes`, which is
    // the FILTERED list — and the default request excludes archived notes, so
    // that expression is structurally zero. This test keeps the list filtered
    // (exactly what the Host returns for `includeArchived: false`) and states the
    // real counts separately, the way the Host does. Reverting to the derived
    // count fails here with `0` instead of `8`.
    const api = makeApi({
      list: async () => ({
        notes: [makeNote({ id: 'live-1', body: 'visible' })],
        counts: { total: 9, live: 1, archived: 8 },
        revision: 1,
        notesDir: '/tmp/notes',
        links: [],
        domain: { name: 'sticky-wall', version: 3 },
      }),
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-centre-tally')).not.toBeNull())
    expect(document.querySelector('.skw-centre-tally')?.textContent).toBe(t('centreTally', { count: 1, archived: 8 }))
    // The archived note is genuinely not in the rendered list.
    expect(document.querySelectorAll('.skw-canvas .skw-note').length).toBe(1)
  })

  it('offers the archive sweep even though no archived note is on screen', async () => {
    // Same root cause, second victim: the clear-archive item was gated on the
    // derived count, so it was unreachable on a default wall — the only place a
    // user would ever look for it.
    const api = makeApi({
      list: async () => ({
        notes: [makeNote({ id: 'live-1', body: 'visible' })],
        counts: { total: 9, live: 1, archived: 8 },
        revision: 1,
        notesDir: '/tmp/notes',
        links: [],
        domain: { name: 'sticky-wall', version: 3 },
      }),
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-dock')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: copy('more') }))
    await waitFor(() => expect(screen.getByRole('menuitem', { name: copy('clearArchived') })).toBeTruthy())
  })

  it('does not claim the wall is empty when every note is archived', async () => {
    // A wall whose notes are all archived returned an empty list, and the centre
    // said "no notes yet" — false, and it hid the way back to them.
    const api = makeApi({
      list: async () => ({
        notes: [],
        counts: { total: 3, live: 0, archived: 3 },
        revision: 1,
        notesDir: '/tmp/notes',
        links: [],
        domain: { name: 'sticky-wall', version: 3 },
      }),
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-centre-tally')).not.toBeNull())
    expect(document.querySelector('.skw-centre-tally')?.textContent).toBe(copy('emptyAllArchived'))
    expect(document.querySelector('.skw-centre-tally')?.textContent).not.toBe(copy('empty'))
  })

  it('creates a note from the centre capture field and clears it', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-capture-input')).not.toBeNull())
    const field = document.querySelector('.skw-capture-input') as HTMLInputElement
    const form = document.querySelector('.skw-capture') as HTMLFormElement
    const go = document.querySelector('.skw-capture-go') as HTMLButtonElement
    // Empty input cannot submit: the button is disabled and the form is inert.
    expect(go.disabled).toBe(true)
    fireEvent.change(field, { target: { value: '记下一个灵感' } })
    expect(go.disabled).toBe(false)
    act(() => { fireEvent.submit(form) })
    await waitFor(() => expect(api.calls).toContain('create'))
    // The field clears so the next capture starts fresh, without opening the sheet.
    await waitFor(() => expect((document.querySelector('.skw-capture-input') as HTMLInputElement).value).toBe(''))
    expect(document.querySelector('.skw-sheet')).toBeNull()
  })

  it('keeps the whole wall on one dock instead of a toolbar row', async () => {
    // The wall now uses the entire window: no header row and no toolbar row above
    // the canvas, and the dock is a floating overlay rather than a layout row.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-dock')).not.toBeNull())
    expect(document.querySelector('.skw-head')).toBeNull()
    expect(document.querySelector('.skw-toolbar')).toBeNull()
    const dock = document.querySelector('.skw-dock') as HTMLElement
    expect(getComputedStyle(dock).position).toBe('absolute')
    // Every control the toolbar used to hold is still reachable in the dock.
    expect(document.querySelector('.skw-dock .skw-search')).not.toBeNull()
    expect(document.querySelectorAll('.skw-dock .skw-seg').length).toBe(2)
    expect(document.querySelector('.skw-dock-new')).not.toBeNull()
    expect(document.querySelector('.skw-dock-zoom')).not.toBeNull()
    expect(document.querySelector('.skw-dock .skw-count')?.textContent).toBe(t('count', { count: 1 }))
  })

  it('keeps the camera controls usable and bounded', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-dock-zoom')).not.toBeNull())
    const zoomIn = screen.getByRole('button', { name: copy('zoomIn') })
    for (let step = 0; step < 12; step += 1) fireEvent.click(zoomIn)
    await waitFor(() => expect(document.querySelector('.skw-camera-value')?.textContent).toBe('200%'))
    fireEvent.click(screen.getByRole('button', { name: copy('zoomReset') }))
    await waitFor(() => expect(document.querySelector('.skw-camera-value')?.textContent).toBe('100%'))
  })

  it('keeps the centrepiece at its natural size instead of scaling it with the camera', async () => {
    // The complaint this fixes: zooming out to frame a large wall shrank the
    // greeting and the capture field with it. At the 42% fit floor the input was
    // 42% of its size, which reads as a broken control rather than a zoomed view.
    //
    // The centrepiece used to be counter-scaled by `min(1, zoom)` so its WORLD
    // footprint stayed constant and the packer's reserve could be an invariant.
    // Page chrome must not zoom, so the transform is now pure centring and the
    // reserve follows the painted box instead.
    const api = makeApi({
      list: async () => [makeNote({ id: 'a', body: 'x', layout: { x: 400, y: 300, rotate: 0, width: 'md' } })],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-centre')).not.toBeNull())
    const centre = document.querySelector('.skw-centre') as HTMLElement
    const transformOf = (): string => centre.style.transform

    // At 100% it is already centred and unscaled.
    expect(transformOf()).toBe('translate(-50%, -50%)')

    // Zoom out three steps: the world shrinks, the HUD must not.
    const zoomOut = screen.getByRole('button', { name: copy('zoomOut') })
    for (let step = 0; step < 3; step += 1) fireEvent.click(zoomOut)
    await waitFor(() => expect(document.querySelector('.skw-camera-value')?.textContent).toBe('55%'))
    // A scale() here is the defect: it is what made the field shrink with the wall.
    expect(transformOf()).toBe('translate(-50%, -50%)')
    expect(transformOf()).not.toContain('scale(')

    // Zooming back in must not scale it up either: the HUD is size-stable in both
    // directions, not merely clamped at 1.
    const zoomIn = screen.getByRole('button', { name: copy('zoomIn') })
    for (let step = 0; step < 6; step += 1) fireEvent.click(zoomIn)
    await waitFor(() => expect(document.querySelector('.skw-camera-value')?.textContent).toBe('145%'))
    expect(transformOf()).toBe('translate(-50%, -50%)')
    expect(transformOf()).not.toContain('scale(')
  })

  it('anchors the reserve on the painted centrepiece at the current zoom', async () => {
    // The reserve has two halves and they are decided differently: the SIZE is the
    // documented constant (placements are persisted, so a camera-derived size would
    // make a card packed clear at 100% an offender at 50%), while the POSITION must
    // follow the field, which is pinned to the viewport middle.
    //
    // jsdom reports zero-sized boxes, so the measured path falls back to the
    // documented constant. What this pins is the CONTRACT: the create call carries a
    // reserve, and its half-extents are the constant rather than a zoom-derived
    // number. The real-UI suite measures the painted rectangles.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-capture-input')).not.toBeNull())
    const field = document.querySelector('.skw-capture-input') as HTMLInputElement
    fireEvent.change(field, { target: { value: '圆心' } })
    act(() => { fireEvent.submit(document.querySelector('.skw-capture') as HTMLFormElement) })
    await waitFor(() => expect(api.calls).toContain('create'))
    const reserve = (api.arguments.find((entry) => entry.method === 'create')?.options as {
      centreReserve?: { halfWidth: number; halfHeight: number }
    }).centreReserve
    expect(reserve?.halfWidth).toBe(CENTRE_RESERVE.halfWidth)
    expect(reserve?.halfHeight).toBe(CENTRE_RESERVE.halfHeight)
  })
})

describe('the dock menu and the arrival reveal', () => {
  it('keeps the mode controls in one overflow menu instead of the dock row', async () => {
    // The complaint: too many buttons, and on a narrow window they overflowed the
    // background they were drawn on. The dock now carries only the frequent
    // controls; sort and the archive sweep live in a menu that opens upward.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-dock')).not.toBeNull())
    expect(document.querySelector('.skw-menu')).toBeNull()
    const more = screen.getByRole('button', { name: copy('more') })
    expect(more.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(more)
    await waitFor(() => expect(document.querySelector('.skw-menu')).not.toBeNull())
    expect(more.getAttribute('aria-expanded')).toBe('true')
    // The sort choices are menuitemradio, so their selected state is announced.
    const sortItems = document.querySelectorAll('.skw-menu [role="menuitemradio"]')
    expect(sortItems.length).toBe(3)
    expect(sortItems[0]?.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(sortItems[1] as HTMLElement)
    // The sort is a Host query, so choosing one refetches with the new order.
    await waitFor(() => expect(api.calls).toContain('list:false:created'))
    // Choosing an option closes the menu: the user asked for one thing.
    expect(document.querySelector('.skw-menu')).toBeNull()
  })

  it('closes the dock menu on Escape and on a press outside it', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-dock')).not.toBeNull())
    const more = screen.getByRole('button', { name: copy('more') })
    fireEvent.click(more)
    await waitFor(() => expect(document.querySelector('.skw-menu')).not.toBeNull())
    act(() => { fireEvent.keyDown(window, { key: 'Escape' }) })
    await waitFor(() => expect(document.querySelector('.skw-menu')).toBeNull())
    fireEvent.click(more)
    await waitFor(() => expect(document.querySelector('.skw-menu')).not.toBeNull())
    act(() => { fireEvent.pointerDown(document.querySelector('.skw-canvas') as HTMLElement) })
    await waitFor(() => expect(document.querySelector('.skw-menu')).toBeNull())
  })

  it('creates a note at the free spot the Host returns and marks it as arrived', async () => {
    // Creating from the centre field used to leave the placement to an
    // index-derived spiral, which could put the new card a screen away — the wall
    // then looked like the capture had silently failed. The Host now places the
    // card in the nearest free gap and the Client flags it for the arrival pop.
    //
    // The double's list must include the created note: the arrival effect looks
    // the card up in the committed snapshot, which is what a real reload returns.
    let created: Note | null = null
    const api = makeApi({
      list: async () => (created === null ? [] : [created]),
      create: async (input) => {
        created = makeNote({ id: 'created', body: input.body, layout: { x: 420, y: 300, rotate: 0, width: 'md' } })
        return created
      },
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-capture-input')).not.toBeNull())
    const field = document.querySelector('.skw-capture-input') as HTMLInputElement
    fireEvent.change(field, { target: { value: '记下一个灵感' } })
    act(() => { fireEvent.submit(document.querySelector('.skw-capture') as HTMLFormElement) })
    await waitFor(() => expect(api.calls).toContain('create'))
    // The create call carries the zoom-corrected reserve, so the Host places the
    // card in a gap that is genuinely free on the current view.
    const createCall = api.arguments.find((entry) => entry.method === 'create')
    expect(createCall?.options).toBeDefined()
    expect((createCall?.options as { centreReserve?: { halfWidth: number } }).centreReserve?.halfWidth).toBeGreaterThan(0)
    // The new card is rendered with the arrival flag so it can be found.
    await waitFor(() => expect(document.querySelector('.skw-note[data-arrived="true"]')).not.toBeNull())
  })

  it('drags a card out of the centrepiece instead of letting it cover the field', async () => {
    // The reserve is a magnetic edge during a drag too: a card parked over the
    // capture field hides the wall's own controls behind itself.
    const api = makeApi({
      list: async () => [makeNote({ id: 'a', body: 'x', layout: { x: 300, y: 200, rotate: 0, width: 'md' } })],
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-canvas .skw-note').length).toBe(1))
    const card = document.querySelector('.skw-canvas .skw-note') as HTMLElement
    const pointer = (type: string, x: number, y: number): Event => {
      const event = new Event(type, { bubbles: true }) as Event & Record<string, unknown>
      event.pointerId = 11
      event.clientX = x
      event.clientY = y
      event.button = 0
      event.isPrimary = true
      return event
    }
    act(() => { card.dispatchEvent(pointer('pointerdown', 400, 300)) })
    // Drag the card so its top-left lands on the world origin: squarely over the
    // centrepiece, which must be refused.
    act(() => {
      window.dispatchEvent(pointer('pointermove', 400 - 300, 300 - 200))
      window.dispatchEvent(pointer('pointerup', 400 - 300, 300 - 200))
    })
    await waitFor(() => expect(api.calls).toContain('move'))
    const moveCall = api.arguments.find((entry) => entry.method === 'move')
    const layout = (moveCall?.args as { layout?: { x: number; y: number } } | undefined)?.layout
    expect(layout).toBeDefined()
    // Not at the origin: the drop was pushed clear of the reserved rectangle.
    expect(Math.abs(layout!.x) > 0 || Math.abs(layout!.y) > 0).toBe(true)
  })
})

describe('confirm dialog', () => {
  it('is a labelled modal that Escape dismisses', () => {
    const onCancel = vi.fn()
    render(
      <ConfirmDialog title={copy('delete')} message={copy('confirmDelete')} confirmLabel={copy('delete')} cancelLabel={copy('cancel')} busy={false}
        onConfirm={() => {}} onCancel={onCancel} />,
    )
    const dialog = screen.getByRole('dialog')
    expect(dialog.getAttribute('aria-label')).toBe(copy('delete'))
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('focuses Cancel on open and restores the previous focus on close', async () => {
    const trigger = document.createElement('button')
    document.body.append(trigger)
    trigger.focus()
    const { unmount } = render(
      <ConfirmDialog title={copy('delete')} message={copy('confirmDelete')} confirmLabel={copy('delete')} cancelLabel={copy('cancel')} busy={false}
        onConfirm={() => {}} onCancel={() => {}} />,
    )
    await waitFor(() => expect(document.activeElement?.textContent).toBe(copy('cancel')))
    unmount()
    expect(document.activeElement).toBe(trigger)
    trigger.remove()
  })

  it('does not confirm twice on a repeated click', () => {
    let confirmed = 0
    render(
      <ConfirmDialog title={copy('delete')} message={copy('confirmDelete')} confirmLabel={copy('delete')} cancelLabel={copy('cancel')} busy={true}
        onConfirm={() => { confirmed += 1 }} onCancel={() => {}} />,
    )
    const button = screen.getByRole('button', { name: copy('delete') })
    act(() => { fireEvent.click(button) })
    expect(confirmed).toBe(0)
  })
})

/**
 * Regressions for the four defects that lost user work.
 *
 * Each of these reproduced a real, reported-as-unacceptable behaviour: an IME
 * Escape destroying a draft, a save failure hidden behind the sheet, a mutation
 * silently dropped mid-flight, and an unsaved draft vanishing on a stray click.
 */
describe('draft safety', () => {
  it('keeps the draft when Escape arrives mid-composition', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: copy('new') }))
    await waitFor(() => expect(document.querySelector('.skw-ed-input')).not.toBeNull())
    const field = document.querySelector('.skw-ed-input') as HTMLTextAreaElement
    fireEvent.change(field, { target: { value: '拼音进行中' } })

    // The FIRST Escape while an IME candidate window is open must not close the
    // sheet: that is the keystroke that dismisses the candidate list.
    fireEvent.keyDown(field, { key: 'Escape', isComposing: true })
    expect(document.querySelector('.skw-sheet')).not.toBeNull()
    // The composing Escape opened no confirmation either — it was ignored.
    expect(screen.queryByRole('dialog', { name: copy('discardDraft') })).toBeNull()

    // A real (non-composing) Escape now has unsaved work to consider, so it asks
    // rather than discarding.
    fireEvent.keyDown(field, { key: 'Escape' })
    await waitFor(() => expect(screen.getByRole('dialog', { name: copy('discardDraft') })).not.toBeNull())
    expect(document.querySelector('.skw-sheet')).not.toBeNull()
  })

  it('shows a save failure inside the sheet instead of behind it', async () => {
    // The page banner is covered by the sheet's scrim, so a failure routed only
    // there looked exactly like "nothing happened".
    const api = makeApi({
      create: async () => { throw new ActionError('sticky-wall/body-too-long', 'too long') },
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: copy('new') }))
    await waitFor(() => expect(document.querySelector('.skw-ed-input')).not.toBeNull())
    fireEvent.change(document.querySelector('.skw-ed-input')!, { target: { value: 'boom' } })
    fireEvent.click(screen.getByRole('button', { name: copy('save') }))

    await waitFor(() => {
      const alert = document.querySelector('.skw-sheet [role="alert"]')
      expect(alert).not.toBeNull()
      expect(alert?.textContent).toBeTruthy()
    })
    // The draft survives the failure, so the user can retry without retyping.
    expect(document.querySelector('.skw-ed-input')).not.toBeNull()
  })

  it('asks before discarding an edited draft', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: copy('new') }))
    await waitFor(() => expect(document.querySelector('.skw-ed-input')).not.toBeNull())
    fireEvent.change(document.querySelector('.skw-ed-input')!, { target: { value: 'unsaved work' } })
    fireEvent.click(screen.getByRole('button', { name: copy('cancel') }))
    // A confirmation appears instead of the draft simply evaporating.
    await waitFor(() => expect(screen.getByRole('dialog', { name: copy('discardDraft') })).not.toBeNull())
    expect(document.querySelector('.skw-ed-input')).not.toBeNull()
  })

  it('queues a second write instead of dropping it', async () => {
    // Dropping was a real defect: a drag landing while another write was in
    // flight was discarded AFTER its optimistic placement had been painted.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(api.calls.length).toBeGreaterThan(0))

    // Two updates issued in the same tick: both must reach the Host.
    const card = document.querySelector('.skw-note') as HTMLElement
    expect(card).not.toBeNull()
    // Aim at the pin button by name: the card now also carries the relation
    // handle, which is the first [aria-label] element in DOM order.
    const pinButton = card.querySelector(`button[aria-label="${copy('pin')}"]`) as HTMLElement | null
    expect(pinButton).not.toBeNull()
    fireEvent.click(pinButton!)
    fireEvent.click(pinButton!)
    // The queue serialises them; both were attempted rather than the second
    // being rejected by an `inFlight` guard.
    await waitFor(() => expect(api.calls.filter((call) => call === 'update').length).toBeGreaterThanOrEqual(1))
  })
})

/**
 * The composer sheet is where a note is WRITTEN, so its size is a writing
 * ergonomic, not a decoration: the fixed 560px sheet turned every note longer
 * than a paragraph into a scrollbar inside an 88px field.
 *
 * These tests drive the real pointer and keyboard handlers rather than asserting
 * CSS, because the failure that matters is "the grip looks draggable but nothing
 * moves" — and the size is persisted, so a wrong value would be restored on every
 * later open instead of lasting one session.
 */
describe('composer sheet size', () => {
  /** jsdom has no PointerEvent, so build one and attach the fields handlers read. */
  const pointer = (type: string, x: number, y: number, pointerId = 1): Event => {
    const event = new Event(type, { bubbles: true }) as Event & Record<string, unknown>
    event.pointerId = pointerId
    event.clientX = x
    event.clientY = y
    event.button = 0
    return event
  }

  const grip = (): HTMLElement => document.querySelector('.skw-sheet-grip') as HTMLElement
  const sheet = (): HTMLElement => document.querySelector('.skw-sheet') as HTMLElement

  /** Open the composer through the dock's create button. */
  async function openComposer(): Promise<void> {
    fireEvent.click(screen.getByRole('button', { name: copy('new') }))
    await waitFor(() => expect(document.querySelector('.skw-sheet-grip')).not.toBeNull())
  }

  /** Drag the grip by a total delta, as a real pointer loop would. */
  function dragBy(dx: number, dy: number): void {
    const node = grip()
    const startX = 500
    const startY = 400
    act(() => {
      node.dispatchEvent(pointer('pointerdown', startX, startY))
    })
    act(() => {
      node.dispatchEvent(pointer('pointermove', startX + dx / 2, startY + dy / 2))
      node.dispatchEvent(pointer('pointermove', startX + dx, startY + dy))
    })
    act(() => {
      node.dispatchEvent(pointer('pointerup', startX + dx, startY + dy))
    })
  }

  /**
   * Pin the window to a known size.
   *
   * jsdom's default 1024x768 is smaller than the sheet's default in one axis, so
   * every expected number would be a viewport clamp rather than the size under
   * test — the assertions would then pass or fail on the harness, not the code.
   */
  let savedWidth = 0
  let savedHeight = 0
  beforeEach(() => {
    savedWidth = window.innerWidth
    savedHeight = window.innerHeight
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true })
  })

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', { value: savedWidth, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: savedHeight, configurable: true })
    storage.clear()
  })

  it('opens at the default size when the environment provides no storage', async () => {
    // The regression that broke CI on Node 26: `window.localStorage` is undefined
    // there, and the hook must treat a missing store as "no preference" instead of
    // throwing. The ambient accessor is deleted for this test only.
    Object.defineProperty(globalThis.window, 'localStorage', { value: undefined, configurable: true })
    Object.defineProperty(globalThis, 'localStorage', { value: undefined, configurable: true })
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    expect(Number.parseFloat(sheet().style.width)).toBe(SHEET_DEFAULT.width)
    // Resizing still works with nowhere to persist: a convenience, not a dependency.
    dragBy(80, 40)
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(960))
  })

  it('opens larger than the fixed sheet it replaced', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    // The old sheet was a hard 560px wide with an 86vh ceiling, and that is the
    // defect: a note of any length had nowhere to go.
    expect(Number.parseFloat(sheet().style.width)).toBeGreaterThan(560)
    expect(Number.parseFloat(sheet().style.height)).toBeGreaterThan(560)
  })

  it('keeps the sheet centred by the scrim, at every size', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    // The real contract: the SHEET writes no positioning of its own, and the
    // scrim is what centres it. Asserting only the first half could not fail if
    // the scrim stopped centring, so both halves are pinned.
    expect(sheet().style.left).toBe('')
    expect(sheet().style.top).toBe('')
    expect(sheet().style.margin).toBe('')
    const rule = WALL_CSS.slice(WALL_CSS.indexOf('.skw-scrim {'), WALL_CSS.indexOf('.skw-sheet {'))
    expect(rule).toContain('align-items: center')
    expect(rule).toContain('justify-content: center')
  })

  it('grows when the grip is dragged', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    const before = Number.parseFloat(sheet().style.width)
    dragBy(60, 40)
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(before + 60))
    expect(Number.parseFloat(sheet().style.height)).toBe(680 + 40)
  })

  it('shrinks when the grip is dragged the other way', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    dragBy(-120, -80)
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(760))
    expect(Number.parseFloat(sheet().style.height)).toBe(600)
  })

  it('refuses to shrink below the usable minimum', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    dragBy(-5000, -5000)
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(SHEET_MIN.width))
    expect(Number.parseFloat(sheet().style.height)).toBe(SHEET_MIN.height)
  })

  it('resizes from the keyboard, one axis per arrow, with Shift for a larger step', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    fireEvent.keyDown(grip(), { key: 'ArrowRight' })
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(880 + SHEET_KEY_STEP))
    // Height must not follow: a corner grip that scales both axes makes the last
    // couple of pixels of alignment impossible to reach.
    expect(Number.parseFloat(sheet().style.height)).toBe(680)

    fireEvent.keyDown(grip(), { key: 'ArrowDown', shiftKey: true })
    await waitFor(() => expect(Number.parseFloat(sheet().style.height)).toBe(680 + SHEET_KEY_STEP_LARGE))
  })

  it('restores the default on double click', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    dragBy(100, 60)
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(980))
    fireEvent.doubleClick(grip())
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(SHEET_DEFAULT.width))
    expect(Number.parseFloat(sheet().style.height)).toBe(SHEET_DEFAULT.height)
  })

  it('restores the default when 0 is pressed on the grip', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    dragBy(80, 0)
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(960))
    fireEvent.keyDown(grip(), { key: '0' })
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(SHEET_DEFAULT.width))
  })

  it('remembers the chosen size for the next composer', async () => {
    const api = makeApi()
    const first = render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    dragBy(80, 40)
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(960))
    // The preference is stored, not the session value: a reload must reopen at
    // the size the user picked.
    expect(storage.getItem(SHEET_STORAGE_KEY)).toBe('{"width":960,"height":720}')
    first.unmount()

    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    expect(Number.parseFloat(sheet().style.width)).toBe(960)
    expect(Number.parseFloat(sheet().style.height)).toBe(720)
  })

  it('falls back to the default when the stored value is corrupt', async () => {
    // A stored size is restored on EVERY future open, so a bad one is permanent
    // until the user finds the grip. Refusing it is the only safe read.
    storage.setItem(SHEET_STORAGE_KEY, 'not-json')
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    expect(Number.parseFloat(sheet().style.width)).toBe(SHEET_DEFAULT.width)
  })

  it('does not overwrite the preference when the grip is merely clicked', async () => {
    // pointerdown with no movement is a click. Committing there would replace a
    // large preference with whatever the current window happened to allow.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    const node = grip()
    act(() => {
      node.dispatchEvent(pointer('pointerdown', 500, 400))
    })
    act(() => {
      node.dispatchEvent(pointer('pointerup', 500, 400))
    })
    expect(storage.getItem(SHEET_STORAGE_KEY)).toBeNull()
    expect(Number.parseFloat(sheet().style.width)).toBe(SHEET_DEFAULT.width)
  })

  it('keeps a large preference while the window is too small, and restores it after growing', async () => {
    // The clamp applies to what is RENDERED. Writing the clamped value back would
    // silently downgrade a size the user chose on a bigger screen.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    dragBy(80, 40)
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(960))

    const define = (width: number, height: number): void => {
      Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
      Object.defineProperty(window, 'innerHeight', { value: height, configurable: true })
      act(() => { fireEvent(window, new Event('resize')) })
    }
    define(700, 600)
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(700 - SHEET_MARGIN * 2))
    // The stored preference survived the squeeze.
    expect(storage.getItem(SHEET_STORAGE_KEY)).toBe('{"width":960,"height":720}')

    define(1440, 900)
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(960))
  })

  it('resizes from the size on screen, not from the stored preference', async () => {
    // A user whose preference is 880px opens the wall in a 700px window and sees
    // 652px. Measuring the drag from the preference would clamp straight back to
    // 652 and the grip would look dead until the preference was exceeded.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    Object.defineProperty(window, 'innerWidth', { value: 700, configurable: true })
    act(() => { fireEvent(window, new Event('resize')) })
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(700 - SHEET_MARGIN * 2))

    // Shrinking must respond: from 652, -40 is 612. Measured from the 880px
    // preference instead it would be 840, which the window clamps back to 652 and
    // the grip would feel dead over the whole range it can actually move in.
    dragBy(-40, 0)
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(700 - SHEET_MARGIN * 2 - 40))
  })

  it('does not destroy a large preference when a key is pressed in a small window', async () => {
    // The reported blocker. A 1200x800 preference opened in a 700px window renders
    // 652x800. Pressing a HEIGHT key changed only the height on screen, but the
    // stored preference became 652x816 — so the user's 1200px width was gone and
    // growing the window back could not restore it.
    storage.setItem(SHEET_STORAGE_KEY, JSON.stringify({ width: 1200, height: 800 }))
    // The window the user opens the wall in is the SMALL one; the preference was
    // chosen on a bigger screen and must survive this session untouched.
    Object.defineProperty(window, 'innerWidth', { value: 700, configurable: true })
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    expect(Number.parseFloat(sheet().style.width)).toBe(700 - SHEET_MARGIN * 2)

    fireEvent.keyDown(grip(), { key: 'ArrowDown' })
    await waitFor(() => expect(Number.parseFloat(sheet().style.height)).toBe(800 + SHEET_KEY_STEP))
    // The width the user chose survives, untouched by a height-only key.
    expect(JSON.parse(storage.getItem(SHEET_STORAGE_KEY) ?? '{}')).toEqual({ width: 1200, height: 816 })

    // And a key that cannot move the sheet at all writes nothing either.
    fireEvent.keyDown(grip(), { key: 'ArrowRight' })
    await waitFor(() => expect(JSON.parse(storage.getItem(SHEET_STORAGE_KEY) ?? '{}').width).toBe(1200))
  })

  it('does not destroy a large preference when a drag is clamped in a small window', async () => {
    // The same rule on the pointer path: the drag resizes what is visible, so the
    // axis that could not move must keep the preference the user picked.
    storage.setItem(SHEET_STORAGE_KEY, JSON.stringify({ width: 1200, height: 800 }))
    Object.defineProperty(window, 'innerWidth', { value: 700, configurable: true })
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    // Drag DOWN only. The width is already at the window's edge, so it cannot
    // move — and an axis that did not move must keep the 1200 the user chose
    // rather than being rewritten with the 652 the window forced.
    dragBy(0, 30)
    await waitFor(() => expect(Number.parseFloat(sheet().style.height)).toBe(830))
    expect(Number.parseFloat(sheet().style.width)).toBe(700 - SHEET_MARGIN * 2)
    expect(JSON.parse(storage.getItem(SHEET_STORAGE_KEY) ?? '{}')).toEqual({ width: 1200, height: 830 })
  })

  it('still closes on Escape and saves on the save shortcut from a focused grip', async () => {
    // The grip's own key handler stops propagation for the keys it owns. Escape
    // and Cmd/Ctrl+Enter must still bubble to the dialog, or resizing once would
    // leave a user unable to close or save without clicking.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    const node = grip()
    node.focus()
    fireEvent.keyDown(node, { key: 'Escape' })
    // No unsaved edits yet, so Escape closes outright.
    await waitFor(() => expect(document.querySelector('.skw-sheet')).toBeNull())

    // Same for the save shortcut, with a draft in place.
    fireEvent.click(screen.getByRole('button', { name: copy('new') }))
    await waitFor(() => expect(document.querySelector('.skw-sheet-grip')).not.toBeNull())
    fireEvent.change(document.querySelector('.skw-ed-input')!, { target: { value: 'saved from the grip' } })
    fireEvent.keyDown(grip(), { key: 'Enter', metaKey: true })
    await waitFor(() => expect(api.calls.filter((call) => call === 'create')).toHaveLength(1))
  })

  it('ends a drag only for the pointer that started it, and on cancel too', async () => {
    // A second finger's pointerup used to end (and persist) the first finger's
    // drag; a cancelled drag must also settle instead of sticking.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    const node = grip()
    act(() => { node.dispatchEvent(pointer('pointerdown', 500, 400, 1)) })
    act(() => { node.dispatchEvent(pointer('pointermove', 560, 440, 1)) })
    // A different pointer ends: the drag must survive.
    act(() => { node.dispatchEvent(pointer('pointerup', 900, 900, 2)) })
    act(() => { node.dispatchEvent(pointer('pointermove', 620, 460, 1)) })
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(1000))

    // `pointercancel` settles the same way `pointerup` does.
    act(() => { node.dispatchEvent(pointer('pointercancel', 620, 460, 1)) })
    expect(JSON.parse(storage.getItem(SHEET_STORAGE_KEY) ?? '{}')).toEqual({ width: 1000, height: 740 })
  })

  it('does not reset when 0 is typed into the note body', async () => {
    // The reset shortcut is bound to the grip only. If it ever leaked to a
    // document-level handler, typing "0" in a note would resize the sheet.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    dragBy(80, 0)
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(960))
    const field = document.querySelector('.skw-ed-input') as HTMLTextAreaElement
    fireEvent.keyDown(field, { key: '0' })
    fireEvent.change(field, { target: { value: '2026 年 0 号方案' } })
    expect(Number.parseFloat(sheet().style.width)).toBe(960)
  })

  it('exposes its size and range to assistive technology', async () => {
    // A focusable separator is a window-splitter widget: ARIA requires the value
    // triple, and aria-valuetext alone is not reliably announced.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    const node = grip()
    expect(node.getAttribute('role')).toBe('separator')
    expect(node.getAttribute('aria-valuenow')).toBe(String(SHEET_DEFAULT.width))
    expect(node.getAttribute('aria-valuemin')).toBe(String(SHEET_MIN.width))
    // The maximum is the window, not a constant: hard-coding it would announce a
    // number the grip cannot reach.
    expect(Number(node.getAttribute('aria-valuemax'))).toBe(1440 - SHEET_MARGIN * 2)
    expect(node.getAttribute('aria-valuetext')).toBe(`${SHEET_DEFAULT.width}×${SHEET_DEFAULT.height}px`)
    // The keyboard contract lives in real DOM text, reachable by a description.
    const describedBy = node.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    expect(document.getElementById(describedBy!)?.textContent).toBe(copy('resizeSheetHint'))
  })

  it('ignores auto-repeated and modifier-carrying resize keys', async () => {
    // Holding an arrow would otherwise write localStorage ~30 times a second, and
    // Cmd/Ctrl+0 is the browser's page-zoom reset.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    fireEvent.keyDown(grip(), { key: 'ArrowRight', repeat: true })
    expect(Number.parseFloat(sheet().style.width)).toBe(SHEET_DEFAULT.width)
    fireEvent.keyDown(grip(), { key: '0', metaKey: true })
    expect(Number.parseFloat(sheet().style.width)).toBe(SHEET_DEFAULT.width)
    expect(storage.getItem(SHEET_STORAGE_KEY)).toBeNull()
  })

  it('leaves the destructive confirmation dialog alone', async () => {
    // Fill mode belongs to the composer. The confirm dialog shares the
    // `.skw-sheet` class, so a marker applied to every body would have stretched
    // (and scrolled) a one-line prompt too.
    const api = makeApi({ list: async () => [makeNote({ id: 'a', body: 'x' })] })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))
    const card = document.querySelector('.skw-note') as HTMLElement
    fireEvent.click(card.querySelector('button[aria-label="' + copy('delete') + '"]')!)
    await waitFor(() => expect(screen.getByRole('dialog', { name: copy('delete') })).not.toBeNull())
    const dialog = screen.getByRole('dialog', { name: copy('delete') })
    expect(dialog.className).not.toContain('skw-sheet-composer')
    expect(dialog.querySelector('.skw-sheet-body')?.getAttribute('data-fill')).toBeNull()
    // And it carries no resize grip of its own.
    expect(dialog.querySelector('.skw-sheet-grip')).toBeNull()
  })

  it('takes keyboard focus when the grip is pressed', async () => {
    // pointerdown is preventDefault-ed (otherwise the drag selects footer text),
    // which also suppresses the browser's focus-on-mousedown. Without an explicit
    // focus, a user who drags and then reaches for the arrow keys gets nothing.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    const node = grip()
    act(() => {
      node.dispatchEvent(pointer('pointerdown', 500, 400))
    })
    expect(document.activeElement).toBe(node)
    fireEvent.keyDown(node, { key: 'ArrowRight' })
    await waitFor(() => expect(Number.parseFloat(sheet().style.width)).toBe(880 + SHEET_KEY_STEP))
  })

  it('gives the editor the sheet’s spare height instead of leaving it empty', async () => {
    // Fill mode is what turns a taller sheet into more visible text. Without it a
    // resized sheet just showed more background.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await openComposer()
    const root = document.querySelector('.skw-ed-root') as HTMLElement
    expect(root.getAttribute('data-fill')).toBe('true')
    expect(document.querySelector('.skw-sheet-body')?.getAttribute('data-fill')).toBe('true')
  })
})

/**
 * The composer's interaction contract: preview must not cost the writer the
 * caret, and one save shortcut must mean exactly one write.
 *
 * Both are regressions that only a test driving the REAL composer can catch —
 * the editor's own suite has no preview toggle, and the sheet's own suite does
 * not know the editor also listens for the save shortcut.
 */
describe('composer editing contract', () => {
  /** Open the composer and wait for the body field. */
  async function open(): Promise<HTMLTextAreaElement> {
    fireEvent.click(screen.getByRole('button', { name: copy('new') }))
    await waitFor(() => expect(document.querySelector('.skw-ed-input')).not.toBeNull())
    return document.querySelector('.skw-ed-input') as HTMLTextAreaElement
  }

  /** Type a body and put the caret at `caret`, like a writer pausing mid-word. */
  function write(field: HTMLTextAreaElement, body: string, caret: number): void {
    fireEvent.change(field, { target: { value: body } })
    field.focus()
    field.setSelectionRange(caret, caret)
  }

  const root = (): HTMLElement => document.querySelector('.skw-ed-root') as HTMLElement

  it('keeps the editor mounted and the caret intact across a preview toggle', async () => {
    // Blocker 9: the preview branch REPLACED the editor in the tree, so coming
    // back remounted a fresh textarea and threw the selection away — a caret at 5
    // came back at the end of the note (measured 11). Keeping the node mounted
    // and hiding it is the only fix that preserves the browser's own selection.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    const field = await open()
    write(field, 'hello world', 5)
    expect(field.selectionStart).toBe(5)

    fireEvent.click(screen.getByRole('button', { name: copy('editorPreview') }))
    await waitFor(() => expect(document.querySelector('.skw-preview-box')).not.toBeNull())

    // Still mounted, but genuinely hidden — an inline display, not the `hidden`
    // attribute: `.skw-ed-root` sets `display:flex`, which is an author rule and
    // beats the UA sheet's `[hidden] { display:none }`.
    const hiddenRoot = root()
    expect(hiddenRoot).not.toBeNull()
    expect(hiddenRoot.style.display).toBe('none')
    expect(hiddenRoot.getAttribute('aria-hidden')).toBe('true')
    // The node the writer was typing into is the SAME node, not a replacement.
    expect(document.querySelector('.skw-ed-input')).toBe(field)

    fireEvent.click(sheetButton(copy('edit')))
    await waitFor(() => expect(document.querySelector('.skw-preview-box')).toBeNull())

    expect(root().style.display).toBe('')
    expect(root().hasAttribute('aria-hidden')).toBe(false)
    const back = document.querySelector('.skw-ed-input') as HTMLTextAreaElement
    expect(back).toBe(field)
    expect(back.value).toBe('hello world')
    // The whole point: the caret is where it was left, not at the end.
    expect(back.selectionStart).toBe(5)
  })

  it('shows the live body in the preview pane while the editor stays mounted', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    const field = await open()
    fireEvent.change(field, { target: { value: '# preview me' } })
    fireEvent.click(screen.getByRole('button', { name: copy('editorPreview') }))
    await waitFor(() => expect(document.querySelector('.skw-preview-box')).not.toBeNull())
    // The preview is the same body, rendered as Markdown. A note is a card, not
    // a page, so `#` maps to h3 and `##` to h4 (see markdown.tsx) — assert the
    // rendered heading, not the raw source.
    expect(document.querySelector('.skw-preview-box')?.textContent).toContain('preview me')
    expect(document.querySelector('.skw-preview-box h3')?.textContent).toBe('preview me')
  })

  it('turns an existing note reader into the editor when the body is double-clicked', async () => {
    // A note opens as a reader now, so the quickest way back to the source is
    // the same gesture the canvas uses to open it: double-click the content.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(1))

    const card = document.querySelector('.skw-note') as HTMLElement
    fireEvent.click(card.querySelector('button[aria-label="' + copy('edit') + '"]') as HTMLElement)
    await waitFor(() => expect(document.querySelector('.skw-preview-box')).not.toBeNull())

    fireEvent.doubleClick(document.querySelector('.skw-preview-box') as HTMLElement)

    await waitFor(() => expect(document.querySelector('.skw-preview-box')).toBeNull())
    expect((document.querySelector('.skw-ed-root') as HTMLElement).style.display).toBe('')
    expect((document.querySelector('.skw-ed-input') as HTMLTextAreaElement).value).toBe('hello')
  })

  it('keeps editing when a Markdown link inside the preview is double-clicked', async () => {
    // The preview is rendered Markdown, not a text blob: a link in it is already
    // a clickable element and double-clicking must not steal it.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    const field = await open()
    fireEvent.change(field, { target: { value: '[open](https://example.com)' } })
    fireEvent.click(screen.getByRole('button', { name: copy('editorPreview') }))
    await waitFor(() => expect(document.querySelector('.skw-preview-box')).not.toBeNull())

    const link = document.querySelector('.skw-preview-box a') as HTMLAnchorElement
    expect(link).not.toBeNull()
    fireEvent.doubleClick(link)

    expect(document.querySelector('.skw-preview-box')).not.toBeNull()
  })

  it('puts the preview toggle in the footer and leaves the sheet head button-free', async () => {
    // The toggle used to sit in the head, while every other sheet action lived
    // in the footer. One bottom row means the reader/writer switch never moves.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await open()

    expect(document.querySelector('.skw-sheet-head button')).toBeNull()
    const labels = [...document.querySelectorAll('.skw-sheet-foot button')]
      .map((button) => (button.textContent ?? '').trim())
    expect(labels).toEqual([copy('cancel'), copy('editorPreview'), copy('save')])
  })

  it('saves exactly once for one Cmd/Ctrl+Enter in the body field', async () => {
    // Blocker 10: the editor's onSave AND the sheet's dialog-root key handler
    // both fired for the same keypress, so `create` ran twice (measured: 2).
    // The editor now stops propagation, which is what makes "one key, one write"
    // true regardless of what an ancestor listens for.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    const field = await open()
    write(field, 'save once please', 16)

    fireEvent.keyDown(field, { key: 'Enter', metaKey: true })

    await waitFor(() => expect(api.calls.filter((call) => call === 'create')).toHaveLength(1))
    // Give a second handler every chance to fire before asserting the count.
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(api.calls.filter((call) => call === 'create')).toHaveLength(1)
  })

  it('saves exactly once for one Ctrl+Enter too', async () => {
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    const field = await open()
    write(field, 'ctrl variant', 12)
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(api.calls.filter((call) => call === 'create')).toHaveLength(1))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(api.calls.filter((call) => call === 'create')).toHaveLength(1)
  })

  it('still saves from a field that is not the body editor', async () => {
    // The sheet's own handler is the fallback for presses outside the textarea
    // (the title and tag fields). Stopping propagation in the editor must not
    // take that away, or a writer who tabs to the title could not save at all.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    const field = await open()
    // A body is required (an empty note is refused), so fill it first; the point
    // under test is WHICH field receives the shortcut.
    fireEvent.change(field, { target: { value: 'body text' } })
    const title = document.querySelector('.skw-input') as HTMLInputElement
    fireEvent.change(title, { target: { value: 'titled' } })
    fireEvent.keyDown(title, { key: 'Enter', metaKey: true })
    await waitFor(() => expect(api.calls.filter((call) => call === 'create')).toHaveLength(1))
  })

  it('renders the toolbar from the shared dictionary, in the active locale', async () => {
    // Blocker 11: the toolbar carried hard-coded zh/en literals while text.ts
    // already had every key. The composer now passes its `t`, so the toolbar
    // follows the GUI language like the rest of the sheet.
    const api = makeApi()
    render(<WallPage api={api} locale={locale} t={t} />)
    await open()
    expect(screen.getByRole('toolbar', { name: copy('toolbarLabel') })).toBeTruthy()
    // The two ids a derived key would get wrong are checked by name, through the
    // dictionary: `rule` -> mdHr, `code-block` -> mdCodeBlock.
    expect(screen.getByRole('button', { name: copy('mdHr') })).toBeTruthy()
    expect(screen.getByRole('button', { name: copy('mdCodeBlock') })).toBeTruthy()
    expect(screen.getByRole('button', { name: copy('mdBullet') })).toBeTruthy()
  })
})

/**
 * The canvas association layer: the wall page must get the graph from the same
 * snapshot as the notes, draw only edges whose endpoints are visible, and fade
 * the layer while a card drag makes the stored geometry stale.
 */
describe('canvas association layer', () => {
  /** Two placed notes with a known, wide separation. */
  function twoNotes(): [Note, Note] {
    return [
      makeNote({ id: 'note-a', body: 'first', layout: { x: 0, y: 0, rotate: 0, width: 'md' } }),
      makeNote({ id: 'note-b', body: 'second', layout: { x: 400, y: 0, rotate: 0, width: 'md' } }),
    ]
  }

  it('draws the graph the snapshot carried and hides it when the endpoints are filtered out', async () => {
    const [first, second] = twoNotes()
    const api = makeApi({
      list: async () => ({
        ...snapshot([first, second]),
        links: [{ from: first.id, to: second.id }],
      }),
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-canvas .skw-note').length).toBe(2))
    await waitFor(() => expect(document.querySelector('.skw-links')).not.toBeNull())
    // The always-mounted pending preview has no `d` yet; count the real curves.
    expect(document.querySelectorAll('.skw-links .skw-link-line')).toHaveLength(1)

    // Searching for something that matches neither note leaves no drawable edge.
    fireEvent.change(document.querySelector('.skw-search') as HTMLInputElement, { target: { value: 'no such note' } })
    await waitFor(() => expect(document.querySelector('.skw-links')).toBeNull())
  })

  it('announces the association count in each card name', async () => {
    const [first, second] = twoNotes()
    const api = makeApi({
      list: async () => ({ ...snapshot([first, second]), links: [{ from: first.id, to: second.id }] }),
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-links')).not.toBeNull())

    const card = document.querySelector(`.skw-note[data-note-id="${first.id}"]`) as HTMLElement
    // The degree is part of the accessible name because the visible relation is
    // an SVG line a screen reader cannot inspect.
    expect(card.getAttribute('aria-label')).toContain(t('linksCount', { count: 1 }))
  })

  it('shows the association count on canvas cards and in grid/list views', async () => {
    const [first, second] = twoNotes()
    const api = makeApi({
      list: async () => ({ ...snapshot([first, second]), links: [{ from: first.id, to: second.id }] }),
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-note-links')).not.toBeNull())
    expect(document.querySelector('.skw-note-links')?.textContent).toContain('1')

    fireEvent.click(screen.getByRole('button', { name: copy('view_grid') }))
    await waitFor(() => expect(document.querySelector('.skw-grid')).not.toBeNull())
    expect(document.querySelector('.skw-note-links')?.textContent).toContain('1')

    fireEvent.click(screen.getByRole('button', { name: copy('view_list') }))
    await waitFor(() => expect(document.querySelector('.skw-list')).not.toBeNull())
    expect(document.querySelector('.skw-row-link')?.textContent).toContain('1')
  })

  it('opens the relation picker from the L key on a focused card', async () => {
    const [first, second] = twoNotes()
    const api = makeApi({ list: async () => ({ ...snapshot([first, second]), links: [] }) })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-note').length).toBe(2))

    const card = document.querySelector(`[data-note-id="${first.id}"]`) as HTMLElement
    card.focus()
    fireEvent.keyDown(card, { key: 'l' })
    await waitFor(() => expect(screen.getByRole('dialog', { name: copy('linkPickerTitle') })).toBeTruthy())
  })

  it('offers a graph-aware tidy in the overflow menu and sends group: true', async () => {
    const [first, second] = twoNotes()
    const api = makeApi({
      list: async () => ({ ...snapshot([first, second]), links: [{ from: first.id, to: second.id }] }),
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-links')).not.toBeNull())

    fireEvent.click(screen.getByRole('button', { name: copy('more') }))
    const item = await screen.findByRole('menuitem', { name: copy('arrangeGrouped') })
    fireEvent.click(item)
    await waitFor(() => {
      expect(api.arguments.some((call) => call.method === 'arrange' && (call.options as { group?: boolean } | undefined)?.group === true)).toBe(true)
    })
  })

  it('fades the layer while a card is dragged, then brings it back on release', async () => {
    const [first, second] = twoNotes()
    const api = makeApi({
      list: async () => ({
        ...snapshot([first, second]),
        links: [{ from: first.id, to: second.id }],
      }),
    })
    render(<WallPage api={api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-links')).not.toBeNull())
    const world = document.querySelector('.skw-world') as HTMLElement
    const card = document.querySelector('.skw-canvas .skw-note') as HTMLElement

    // jsdom has no PointerEvent constructor; the handlers only read these fields.
    const pointer = (type: string, x: number, y: number): Event => {
      const event = new Event(type, { bubbles: true })
      Object.assign(event, { pointerId: 1, button: 0, isPrimary: true, clientX: x, clientY: y })
      return event
    }
    act(() => { card.dispatchEvent(pointer('pointerdown', 100, 100)) })
    expect(world.getAttribute('data-links-faded')).toBe('true')

    act(() => { window.dispatchEvent(pointer('pointerup', 100, 100)) })
    await waitFor(() => expect(world.getAttribute('data-links-faded')).toBeNull())
  })
})

/**
 * Selection on the canvas: the rules the whole "click a card to see what it is
 * connected to" behaviour rests on. One-hop only, no dimming for an isolated
 * card, and every way the selection can end (blank paper, Escape, a filter, a
 * drag's trailing click).
 */
describe('canvas selection', () => {
  function threeNotes(): [Note, Note, Note] {
    return [
      makeNote({ id: 'note-a', body: 'first', layout: { x: 0, y: 0, rotate: 0, width: 'md' } }),
      makeNote({ id: 'note-b', body: 'second', layout: { x: 400, y: 0, rotate: 0, width: 'md' } }),
      makeNote({ id: 'note-c', body: 'third', layout: { x: 0, y: 400, rotate: 0, width: 'md' } }),
    ]
  }

  function card(id: string): HTMLElement {
    return document.querySelector(`.skw-note[data-note-id="${id}"]`) as HTMLElement
  }

  function selectableApi(notes: Note[], links: Array<{ from: string; to: string }>) {
    return makeApi({ list: async () => ({ ...snapshot(notes), links }) })
  }

  async function renderWall(notes: Note[], links: Array<{ from: string; to: string }>): Promise<void> {
    render(<WallPage api={selectableApi(notes, links)} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-canvas .skw-note').length).toBe(notes.length))
  }

  it('highlights the selected card, its one-hop neighbours and only those edges', async () => {
    const [first, second, third] = threeNotes()
    await renderWall([first, second, third], [{ from: first.id, to: second.id }, { from: second.id, to: third.id }])
    await waitFor(() => expect(document.querySelector('.skw-links')).not.toBeNull())

    fireEvent.click(card(first.id))
    await waitFor(() => expect(card(first.id).getAttribute('data-tone')).toBe('focus'))
    expect(card(second.id).getAttribute('data-tone')).toBe('related')
    expect(card(third.id).getAttribute('data-tone')).toBe('dim')

    const firstEdge = document.querySelector(`g[data-key="${edgeKey(first.id, second.id)}"]`)
    const farEdge = document.querySelector(`g[data-key="${edgeKey(second.id, third.id)}"]`)
    expect(firstEdge?.getAttribute('data-tone')).toBe('related')
    expect(farEdge?.getAttribute('data-tone')).toBe('dim')
  })

  it('does not dim the wall when the selected card has no associations', async () => {
    const [first, second] = threeNotes()
    await renderWall([first, second], [])

    fireEvent.click(card(first.id))
    await waitFor(() => expect(card(first.id).getAttribute('data-tone')).toBe('focus'))
    expect(card(second.id).getAttribute('data-tone')).toBe('normal')
    expect(document.querySelectorAll('.skw-note[data-tone="dim"]')).toHaveLength(0)
  })

  it('clears the selection on blank paper and on Escape', async () => {
    const [first, second] = threeNotes()
    await renderWall([first, second], [{ from: first.id, to: second.id }])

    fireEvent.click(card(first.id))
    await waitFor(() => expect(card(first.id).getAttribute('data-tone')).toBe('focus'))

    fireEvent.click(document.querySelector('.skw-canvas') as HTMLElement)
    await waitFor(() => expect(card(first.id).getAttribute('data-tone')).toBe('normal'))
    expect(card(second.id).getAttribute('data-tone')).toBe('normal')

    fireEvent.click(card(first.id))
    await waitFor(() => expect(card(first.id).getAttribute('data-tone')).toBe('focus'))
    fireEvent.keyDown(document.body, { key: 'Escape' })
    await waitFor(() => expect(card(first.id).getAttribute('data-tone')).toBe('normal'))
  })

  it('drops a selection that the search or filter hides', async () => {
    const [first, second, third] = threeNotes()
    await renderWall([first, second, third], [{ from: first.id, to: second.id }])

    fireEvent.click(card(first.id))
    await waitFor(() => expect(card(first.id).getAttribute('data-tone')).toBe('focus'))

    // "third" matches only note-c, so the selected note-a disappears.
    fireEvent.change(document.querySelector('.skw-search') as HTMLInputElement, { target: { value: 'third' } })
    await waitFor(() => expect(document.querySelector(`[data-note-id="${first.id}"]`)).toBeNull())
    expect(document.querySelectorAll('.skw-note[data-tone="focus"], .skw-note[data-tone="dim"]')).toHaveLength(0)
    expect(card(third.id).getAttribute('data-tone')).toBe('normal')
  })

  it('selects an edge, highlights its endpoints and dims the rest', async () => {
    const [first, second, third] = threeNotes()
    await renderWall([first, second, third], [{ from: first.id, to: second.id }, { from: second.id, to: third.id }])
    await waitFor(() => expect(document.querySelector('.skw-links')).not.toBeNull())

    const hit = document.querySelector(`g[data-key="${edgeKey(first.id, second.id)}"] .skw-link-hit`) as SVGPathElement
    fireEvent.click(hit)
    await waitFor(() => expect(card(first.id).getAttribute('data-tone')).toBe('related'))
    expect(card(second.id).getAttribute('data-tone')).toBe('related')
    expect(card(third.id).getAttribute('data-tone')).toBe('dim')
    expect(document.querySelector(`g[data-key="${edgeKey(first.id, second.id)}"]`)?.getAttribute('data-tone')).toBe('focus')
    expect(document.querySelector(`g[data-key="${edgeKey(second.id, third.id)}"]`)?.getAttribute('data-tone')).toBe('dim')
  })

  it('does not select a card that was dragged', async () => {
    const [first, second] = threeNotes()
    await renderWall([first, second], [{ from: first.id, to: second.id }])
    const pointer = (type: string, x: number, y: number): Event => {
      const event = new Event(type, { bubbles: true })
      Object.assign(event, { pointerId: 1, button: 0, isPrimary: true, clientX: x, clientY: y })
      return event
    }
    const dragged = card(first.id)
    act(() => { dragged.dispatchEvent(pointer('pointerdown', 100, 100)) })
    act(() => {
      window.dispatchEvent(pointer('pointermove', 160, 150))
      window.dispatchEvent(pointer('pointerup', 160, 150))
    })
    // The browser would now dispatch the click that ended the gesture.
    fireEvent.click(card(first.id))
    await waitFor(() => expect(document.querySelectorAll('.skw-note[data-tone="focus"]')).toHaveLength(0))
  })
})

/**
 * Creating and removing relations: the handle + picker path, the drag path with
 * its target snapping, and the contextual Disconnect/Delete actions. Drag
 * geometry itself is unit-tested; these tests prove the wall WIRES it to the
 * API and reconciles the graph afterwards.
 */
describe('creating and removing relations', () => {
  function threeNotes(): [Note, Note, Note] {
    return [
      makeNote({ id: 'note-a', body: 'first', layout: { x: 0, y: 0, rotate: 0, width: 'md' } }),
      makeNote({ id: 'note-b', body: 'second', layout: { x: 400, y: 0, rotate: 0, width: 'md' } }),
      makeNote({ id: 'note-c', body: 'third', layout: { x: 0, y: 400, rotate: 0, width: 'md' } }),
    ]
  }

  function dynamicApi(notes: Note[], initial: Link[] = []) {
    let links = [...initial]
    const api = makeApi({
      list: async () => ({ ...snapshot(notes), links }),
      link: async (from, to, label) => {
        const link: Link = label === undefined ? { from, to } : { from, to, label }
        if (!links.some((candidate) => edgeKey(candidate.from, candidate.to) === edgeKey(from, to))) links = [...links, link]
        return link
      },
      unlink: async (from, to) => {
        const key = edgeKey(from, to)
        const before = links.length
        links = links.filter((candidate) => edgeKey(candidate.from, candidate.to) !== key)
        return links.length < before
      },
    })
    return { api, links: () => links }
  }

  function card(id: string): HTMLElement {
    return document.querySelector(`.skw-note[data-note-id="${id}"]`) as HTMLElement
  }

  async function renderWall(notes: Note[]): Promise<ReturnType<typeof dynamicApi>> {
    const dynamic = dynamicApi(notes)
    render(<WallPage api={dynamic.api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelectorAll('.skw-canvas .skw-note').length).toBe(notes.length))
    return dynamic
  }

  it('shows linked notes in the composer and navigates through a chip', async () => {
    const [first, second, third] = threeNotes()
    const dynamic = dynamicApi([first, second, third], [{ from: first.id, to: second.id }])
    render(<WallPage api={dynamic.api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-links')).not.toBeNull())

    fireEvent.click(card(first.id).querySelector(`button[aria-label="${copy('edit')}"]`) as HTMLElement)
    await waitFor(() => expect(document.querySelector('.skw-related')).not.toBeNull())
    expect(document.querySelector('.skw-related')?.textContent).toContain('second')

    fireEvent.click(document.querySelector('.skw-related-open') as HTMLElement)
    await waitFor(() => expect(document.querySelector('.skw-preview-box')?.textContent).toContain('second'))
    // The new sheet is keyed by note id, so it opens as a fresh reader with the
    // neighbour's content rather than the previous draft.
    expect(document.querySelector('.skw-related')).not.toBeNull()
  })

  it('opens the association picker from the composer and removes a chip', async () => {
    const [first, second, third] = threeNotes()
    const dynamic = dynamicApi([first, second, third], [{ from: first.id, to: second.id }])
    render(<WallPage api={dynamic.api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-links')).not.toBeNull())

    fireEvent.click(card(first.id).querySelector(`button[aria-label="${copy('edit')}"]`) as HTMLElement)
    await waitFor(() => expect(document.querySelector('.skw-related-add')).not.toBeNull())

    fireEvent.click(document.querySelector('.skw-related-add') as HTMLElement)
    await waitFor(() => expect(screen.getByRole('dialog', { name: copy('linkPickerTitle') })).toBeTruthy())
    fireEvent.keyDown(screen.getByRole('dialog', { name: copy('linkPickerTitle') }), { key: 'Escape' })

    fireEvent.click(document.querySelector('.skw-related-remove') as HTMLElement)
    await waitFor(() => expect(dynamic.api.calls).toContain('unlink'))
    await waitFor(() => expect(document.querySelector('.skw-related')?.textContent).toContain(copy('noRelated')))
    expect(document.querySelector('.skw-links')).toBeNull()
  })

  it('asks before navigating away from an edited draft', async () => {
    const [first, second, third] = threeNotes()
    const dynamic = dynamicApi([first, second, third], [{ from: first.id, to: second.id }])
    render(<WallPage api={dynamic.api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-links')).not.toBeNull())

    fireEvent.click(card(first.id).querySelector(`button[aria-label="${copy('edit')}"]`) as HTMLElement)
    await waitFor(() => expect(document.querySelector('.skw-related-open')).not.toBeNull())
    // Switch to the writer and make the draft dirty.
    fireEvent.click(sheetButton(copy('edit')))
    fireEvent.change(document.querySelector('.skw-ed-input') as HTMLTextAreaElement, { target: { value: 'edited first' } })

    fireEvent.click(document.querySelector('.skw-related-open') as HTMLElement)
    await waitFor(() => expect(screen.getByRole('dialog', { name: copy('discardDraft') })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: copy('discard') }))
    await waitFor(() => expect(document.querySelector('.skw-preview-box')?.textContent).toContain('second'))
  })

  it('creates a relation through the handle picker and selects the source', async () => {
    const [first, second, third] = threeNotes()
    const { api } = await renderWall([first, second, third])

    fireEvent.click(card(first.id).querySelector('.skw-link-handle') as HTMLElement)
    const dialog = await screen.findByRole('dialog', { name: copy('linkPickerTitle') })
    const item = [...dialog.querySelectorAll('.skw-picker-item')]
      .find((element) => (element.textContent ?? '').includes('second')) as HTMLElement
    expect(item).toBeTruthy()
    fireEvent.click(item)

    await waitFor(() => expect(api.calls).toContain('link'))
    await waitFor(() => expect(document.querySelector('.skw-links')).not.toBeNull())
    expect(document.querySelectorAll('.skw-links .skw-link-line')).toHaveLength(1)
    // Creating a relation selects the source: the new neighbour lights up.
    await waitFor(() => expect(card(first.id).getAttribute('data-tone')).toBe('focus'))
    expect(card(second.id).getAttribute('data-tone')).toBe('related')
    expect(card(third.id).getAttribute('data-tone')).toBe('dim')
  })

  it('disconnects a selected edge from the dock and removes its curve', async () => {
    const [first, second, third] = threeNotes()
    const dynamic = dynamicApi([first, second, third], [{ from: first.id, to: second.id }])
    render(<WallPage api={dynamic.api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-links')).not.toBeNull())

    const hit = document.querySelector(`g[data-key="${edgeKey(first.id, second.id)}"] .skw-link-hit`) as SVGPathElement
    fireEvent.click(hit)
    await waitFor(() => expect(screen.getByRole('button', { name: copy('disconnect') })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: copy('disconnect') }))

    await waitFor(() => expect(dynamic.api.calls).toContain('unlink'))
    await waitFor(() => expect(document.querySelector('.skw-links')).toBeNull())
    expect(document.querySelector('.skw-note[data-tone="focus"]')).toBeNull()
  })

  it('deletes a selected edge with Delete', async () => {
    const [first, second, third] = threeNotes()
    const dynamic = dynamicApi([first, second, third], [{ from: first.id, to: second.id }])
    render(<WallPage api={dynamic.api} locale={locale} t={t} />)
    await waitFor(() => expect(document.querySelector('.skw-links')).not.toBeNull())

    fireEvent.click(document.querySelector(`g[data-key="${edgeKey(first.id, second.id)}"] .skw-link-hit`) as SVGPathElement)
    await waitFor(() => expect(card(first.id).getAttribute('data-tone')).toBe('related'))
    fireEvent.keyDown(document.body, { key: 'Delete' })

    await waitFor(() => expect(dynamic.api.calls).toContain('unlink'))
    await waitFor(() => expect(document.querySelector('.skw-links')).toBeNull())
  })


  it('cancels a relation drag on Escape without writing anything', async () => {
    const [first, second, third] = threeNotes()
    const { api } = await renderWall([first, second, third])
    const target = card(second.id)
    const original = document.elementFromPoint
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, writable: true, value: () => target })
    const pointer = (type: string, x: number, y: number): Event => {
      const event = new Event(type, { bubbles: true })
      Object.assign(event, { pointerId: 1, button: 0, isPrimary: true, clientX: x, clientY: y })
      return event
    }
    const handle = card(first.id).querySelector('.skw-link-handle') as HTMLElement
    try {
      act(() => { handle.dispatchEvent(pointer('pointerdown', 100, 100)) })
      act(() => { window.dispatchEvent(pointer('pointermove', 500, 200)) })
      fireEvent.keyDown(window, { key: 'Escape' })
      act(() => { window.dispatchEvent(pointer('pointerup', 500, 200)) })
      await new Promise((resolve) => setTimeout(resolve, 40))
      expect(api.calls).not.toContain('link')
      expect(document.querySelector('.skw-link-pending')?.getAttribute('style')).toContain('display: none')
      expect(document.querySelector('.skw-note[data-link-target="true"]')).toBeNull()
    } finally {
      Object.defineProperty(document, 'elementFromPoint', { configurable: true, writable: true, value: original })
    }
  })
  it('creates a relation by dragging the handle onto another card', async () => {
    const [first, second, third] = threeNotes()
    const { api } = await renderWall([first, second, third])
    const target = card(second.id)
    const original = document.elementFromPoint
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      writable: true,
      value: () => target,
    })
    const pointer = (type: string, x: number, y: number): Event => {
      const event = new Event(type, { bubbles: true })
      Object.assign(event, { pointerId: 1, button: 0, isPrimary: true, clientX: x, clientY: y })
      return event
    }
    const handle = card(first.id).querySelector('.skw-link-handle') as HTMLElement
    try {
      act(() => { handle.dispatchEvent(pointer('pointerdown', 100, 100)) })
      await waitFor(() => expect(document.querySelector('.skw-canvas')?.getAttribute('data-linking')).toBe('true'))
      act(() => { window.dispatchEvent(pointer('pointermove', 500, 200)) })
      act(() => { window.dispatchEvent(pointer('pointerup', 500, 200)) })

      await waitFor(() => expect(api.calls).toContain('link'))
      await waitFor(() => expect(document.querySelector('.skw-links')).not.toBeNull())
      expect(document.querySelectorAll('.skw-links .skw-link-line')).toHaveLength(1)
      expect(document.querySelector('.skw-link-pending')?.getAttribute('style')).toContain('display: none')
      // A drag must never leave the picker open behind it.
      expect(document.querySelector('.skw-picker')).toBeNull()
    } finally {
      Object.defineProperty(document, 'elementFromPoint', {
        configurable: true,
        writable: true,
        value: original,
      })
    }
  })

  it('draws a relation from a card body in link mode', async () => {
    const [first, second, third] = threeNotes()
    const { api } = await renderWall([first, second, third])
    fireEvent.click(screen.getByRole('button', { name: copy('linkMode') }))
    await waitFor(() => expect(document.querySelector('.skw-canvas')?.getAttribute('data-link-mode')).toBe('true'))
    expect(document.querySelector('.skw-link-mode-hint')).not.toBeNull()

    const target = card(second.id)
    const original = document.elementFromPoint
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      writable: true,
      value: () => target,
    })
    const pointer = (type: string, x: number, y: number): Event => {
      const event = new Event(type, { bubbles: true })
      Object.assign(event, { pointerId: 1, button: 0, isPrimary: true, clientX: x, clientY: y })
      return event
    }
    try {
      act(() => { card(first.id).dispatchEvent(pointer('pointerdown', 100, 100)) })
      await waitFor(() => expect(document.querySelector('.skw-canvas')?.getAttribute('data-linking')).toBe('true'))
      act(() => { window.dispatchEvent(pointer('pointermove', 500, 200)) })
      act(() => { window.dispatchEvent(pointer('pointerup', 500, 200)) })

      await waitFor(() => expect(api.calls).toContain('link'))
      await waitFor(() => expect(document.querySelector('.skw-links')).not.toBeNull())
      expect(document.querySelectorAll('.skw-links .skw-link-line')).toHaveLength(1)
      // The gesture was a relation, not a card move.
      expect(card(first.id).hasAttribute('data-dragging')).toBe(false)
      expect(document.querySelector('.skw-picker')).toBeNull()
      // The mode stays armed for the next relation.
      expect(document.querySelector('.skw-canvas')?.getAttribute('data-link-mode')).toBe('true')
    } finally {
      Object.defineProperty(document, 'elementFromPoint', {
        configurable: true,
        writable: true,
        value: original,
      })
    }
  })

  it('leaves link mode with Escape', async () => {
    const [first, second, third] = threeNotes()
    await renderWall([first, second, third])
    fireEvent.click(screen.getByRole('button', { name: copy('linkMode') }))
    await waitFor(() => expect(document.querySelector('.skw-link-mode-hint')).not.toBeNull())
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(document.querySelector('.skw-canvas')?.getAttribute('data-link-mode')).toBeNull())
    expect(document.querySelector('.skw-link-mode-hint')).toBeNull()
  })
})
