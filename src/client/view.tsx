/**
 * The sticky wall page, its free canvas and its composer sheet.
 *
 * State rules: the Host owns every note AND its placement; this page holds only
 * view state (search text, filter, camera, the in-flight drag/pan). Every
 * mutation goes to the Host and the response is reconciled in place, so two
 * windows on the same wall converge instead of fighting over local state.
 *
 * The canvas has three view modes:
 * - `canvas` — the free board: cards sit where the Host says, drag a card to
 *   move it, drag the empty paper to pan, scroll to pan, ⌘/Ctrl + wheel to zoom,
 *   "整理" repacks them into a compact cluster centred on the world origin.
 * - `grid` — the same notes as a responsive masonry grid, for scanning a lot of
 *   text without the spatial noise.
 * - `list` — a dense one-line-per-note index, for finding a note by title.
 *
 * Four decisions shape the canvas half of this file, and each one is a measured
 * fix rather than a preference:
 *
 * 1. **The camera is a transform, not a scroll container.** A scroll container
 *    forced the wall into a padded surface whose origin moved whenever a card
 *    was dragged past the edge — so the whole wall visibly jumped mid-drag. The
 *    viewport is now `overflow: hidden` and the camera is
 *    `translate3d(pan) scale(zoom)` on one wrapper, written imperatively.
 * 2. **Panning and zooming never re-render.** They touch two style properties on
 *    two nodes. Cards keep their `left`/`top`/`width` and a `rotate()`, so a pan
 *    or a zoom costs zero React work and zero layout.
 * 3. **The wall has a middle.** `arrangeLayouts` packs a compact cluster around
 *    the origin, hugging the reserved centrepiece, and the camera opens on the
 *    wall's bounding-box centre instead of on a top-left corner.
 * 4. **A drop is optimistic.** The card is written to its final world position
 *    on the node and in the note list before the Host round-trip, so the card
 *    never snaps back to where it started while the write is in flight.
 *
 * Markdown is rendered, never parsed as HTML: see `markdown.tsx`.
 */

import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import { CENTRE_RESERVE, LIMITS, WIDTH_PX, edgeKey, type CentreReserve, type Link, type Note, type NoteColor, type NoteLayout, type NotePatch, type NoteWidth, type WallCounts } from '../types.js'
import type { ClientApi } from './api.js'
import { ActionError } from './api.js'
import type { ClientLocaleLike } from './contracts.js'
import { clampLayout, estimateHeight, footprintOf, layoutOf, pushOutOfReserve, rotatedExtent } from '../layout.js'
import { boundaryPoint, cardBoxOf, curvatureOf, linkBounds, linkGeometry, type EdgeBox, type Point } from './edges.js'
import { LinkLayer } from './link-layer.jsx'
import { LinkPicker } from './link-picker.jsx'
import { Markdown, plainTextSummary } from './markdown.jsx'
import { MarkdownEditor, EDITOR_CSS } from './editor.jsx'
import { useSheetSize } from './use-sheet-size.js'
import { SWATCHES, WALL_CSS } from './styles.js'
import type { Translate } from './text.js'

/**
 * True when a key event arrives mid-composition.
 *
 * This mirrors the guard DSH's own shipped `observeComposition` primitive
 * applies, and it is duplicated here (rather than imported) because the sheet's
 * own key handler needs the synchronous check without owning a listener. Getting
 * this wrong is not cosmetic: the first Escape while typing Chinese dismisses the
 * IME candidate window, and without the guard it also destroyed the draft.
 */
function isComposingEvent(event: KeyboardEvent | React.KeyboardEvent): boolean {
  const native = 'nativeEvent' in event ? event.nativeEvent : event
  return native.isComposing === true || native.keyCode === 229
}

/** Which notes the wall shows. */
type Filter = 'all' | 'pinned' | 'archived'
/** The orderings the Host accepts. */
type Sort = 'pinned' | 'created' | 'updated'
/** How the wall lays its notes out. */
type ViewMode = 'canvas' | 'grid' | 'list'
/** Where a card is being rendered: the free canvas or the flowing grid. */
type Surface = 'canvas' | 'grid'

/**
 * How a card/edge is painted relative to the current selection.
 *
 * `normal` is the resting wall; `focus` is the selected note or edge; `related`
 * is a one-hop neighbour (or, for an edge selection, its two endpoints). `dim`
 * is everything else while a selection is active.
 */
type NoteTone = 'normal' | 'related' | 'focus' | 'dim'

/**
 * What the user has selected on the canvas.
 *
 * A selection is VIEW state: it is not persisted, not sent to the Host and not
 * shared between windows. An edge is addressed by its undirected key so a reload
 * that reorders the graph keeps the same edge selected.
 */
type Selection =
  | { kind: 'note'; id: string }
  | { kind: 'link'; key: string }
  | null

/** One draft the composer edits; a null id means "new note". */
interface Draft {
  id: string | null
  title: string
  body: string
  tags: string
  color: NoteColor
  width: NoteWidth
}

/** One linked neighbour shown in the composer's relation block. */
interface RelatedNote {
  note: Note
  label?: string
}

/** Props the `main` slot passes through; the wall owns its own data. */
export interface WallPageProps {
  api: ClientApi
  locale: ClientLocaleLike
  t: Translate
}

/** Zoom limits: below 0.35 a note is unreadable, above 2 it is a magnifier. */
const ZOOM_MIN = 0.35
const ZOOM_MAX = 2
/** Pointer travel, in px, before a press becomes a drag instead of a click. */
const DRAG_THRESHOLD = 3
/** A relation drag starts after this much travel, so a handle click stays a click. */
const LINK_DRAG_THRESHOLD = 8
/** Width cycle order for the resize action. */
const WIDTH_CYCLE: NoteWidth[] = ['sm', 'md', 'lg']
/** World dot grid pitch, in pixels at zoom 1. */
const DOT_PITCH = 22
/** Wheel pan speed for a non-zooming wheel event. */
const WHEEL_PAN = 1
/** How long the "bring the new card into view" camera move takes, in ms. */
const REVEAL_MS = 340
/** How long the arrival highlight stays on a freshly created card, in ms. */
const ARRIVAL_MS = 900
/**
 * Background refresh period, in ms.
 *
 * Slow on purpose. The revision check is cheap and an unchanged revision touches
 * no React state, so the cost of being wrong here is almost nothing — but the
 * cost of being fast is competing with an editor for the main thread, and the
 * focus/visibility triggers already cover the common case.
 */
const REFRESH_MS = 4000

/** The sidebar glyph: a small stack of notes, sized by the sidebar slot. */
export function SidebarGlyph({ size = 18 }: { size?: number }): JSX.Element {
  return (
    <svg className="skw-glyph" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="4" y="7.5" width="11.5" height="11.5" rx="2" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8.5 5.2h8.2a2.4 2.4 0 0 1 2.4 2.4v8.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M6.9 11h5.7M6.9 14.4h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.75" />
    </svg>
  )
}

/** Localized relative time; falls back to the date for older notes. */
function formatTime(iso: string, locale: string): string {
  const stamp = new Date(iso)
  if (Number.isNaN(stamp.getTime())) return iso
  const now = Date.now()
  const minutes = Math.round((now - stamp.getTime()) / 60_000)
  const zh = locale.toLowerCase().startsWith('zh')
  if (minutes < 1) return zh ? '刚刚' : 'just now'
  if (minutes < 60) return zh ? `${minutes} 分钟前` : `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return zh ? `${hours} 小时前` : `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days < 7) return zh ? `${days} 天前` : `${days}d ago`
  return stamp.toLocaleDateString(zh ? 'zh-CN' : 'en-US', { month: 'short', day: 'numeric' })
}

/**
 * Split the tag field into the list the Host accepts.
 *
 * The separator is a COMMA only, never whitespace. The field used to be split on
 * `/[,，\s]+/` and joined with a single space when opened, so a legitimate tag
 * containing a space (`hello world` is accepted by the store, which only
 * collapses runs of whitespace) was torn in two by the next save — and because
 * every save resends the whole tag list, editing just the title did it too.
 * A comma cannot appear in a tag, so this round-trip is lossless.
 */
function parseTags(raw: string): string[] {
  return raw
    .split(/[,，]/)
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '')
}

/** Render a note's tag list back into the field, losslessly. */
function formatTags(tags: readonly string[]): string {
  return tags.join(', ')
}

/** Clamp one zoom value into the declared camera range. */
function clampZoom(value: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value))
}

/** True when two notes are field-for-field identical, placement included. */
function sameNote(left: Note, right: Note): boolean {
  if (
    left.title !== right.title ||
    left.body !== right.body ||
    left.color !== right.color ||
    left.pinned !== right.pinned ||
    left.archived !== right.archived ||
    left.createdAt !== right.createdAt ||
    left.updatedAt !== right.updatedAt ||
    left.tags.length !== right.tags.length ||
    left.tags.some((tag, index) => tag !== right.tags[index])
  ) {
    return false
  }
  if (left.layout === right.layout) return true
  if (left.layout === null || right.layout === null) return false
  return (
    left.layout.x === right.layout.x &&
    left.layout.y === right.layout.y &&
    left.layout.rotate === right.layout.rotate &&
    left.layout.width === right.layout.width
  )
}

/**
 * Keep the previous object identity for notes that did not change.
 *
 * The RPC hands back a freshly parsed array after every mutation, so a plain
 * `setNotes` would give every card a new object and re-render the whole wall —
 * including re-parsing the Markdown of hundreds of notes that did not change.
 * Reusing the old objects lets `memo` skip them. Returns the previous array
 * itself when nothing changed at all, which also stops the parent re-rendering.
 */
function reconcileNotes(previous: readonly Note[], next: readonly Note[]): Note[] {
  const byId = new Map(previous.map((note) => [note.id, note]))
  let changed = previous.length !== next.length
  const merged = next.map((note) => {
    const old = byId.get(note.id)
    if (old !== undefined && sameNote(old, note)) return old
    changed = true
    return note
  })
  return changed ? merged : (previous as Note[])
}

/**
 * The composer sheet: create or edit one note.
 *
 * Three behaviours here are repairs of real, user-visible defects:
 *
 * 1. **IME safety.** The sheet's own key handling used to close the editor on
 *    Escape with no composition guard, so cancelling an IME candidate window
 *    (the natural first Escape while typing Chinese) destroyed the whole draft.
 *    Every key path is now gated on {@link isComposingEvent}, and the body field
 *    is the shared `MarkdownEditor`, which owns the full composition contract.
 *
 * 2. **A save failure is visible.** The error is rendered INSIDE the sheet, next
 *    to the buttons the user is pressing. It used to go to the page-level banner,
 *    which the sheet's scrim covers — pressing Save appeared to do nothing.
 *
 * 3. **Leaving is deliberate.** Escape, a scrim click and Cancel all go through
 *    {@link requestClose}, which confirms when the draft holds unsaved edits.
 *
 * 4. **The sheet is the user's size.** It used to be a fixed 560px box with an
 *    86vh ceiling, so anything longer than a paragraph meant a scrollbar inside
 *    an 88px field while two thirds of the window sat empty. It is now large by
 *    default and resizable by pointer, keyboard and double-click, still centred
 *    by the scrim. The size lives in `use-sheet-size.ts`; see that module for the
 *    one rule that is easy to get wrong (a resize measures from the size ON
 *    SCREEN, and only the PREFERENCE is persisted).
 */
function Composer({
  draft,
  t,
  locale,
  busy,
  error,
  status,
  onChange,
  onSave,
  onCancel,
  related,
  onAddRelated,
  onRemoveRelated,
  onNavigateRelated,
}: {
  draft: Draft
  t: Translate
  locale: string
  busy: boolean
  error: string
  status: 'idle' | 'saving' | 'saved' | 'failed'
  onChange(patch: Partial<Draft>): void
  onSave(): void
  onCancel(): void
  /** The relation neighbourhood of the note being edited, empty for a new note. */
  related: readonly RelatedNote[]
  onAddRelated(): void
  onRemoveRelated(note: Note): void
  onNavigateRelated(note: Note): void
}): JSX.Element {
  /**
   * An EXISTING note opens as a reader, a new one opens as a writer.
   *
   * The sheet used to be an editor only: opening a note put a textarea full of
   * Markdown in front of someone who just wanted to read it, and the only way out
   * was Save (which also closed the sheet) or Cancel. An existing note therefore
   * starts in the rendered view, and `编辑` switches to the fields. A new note has
   * nothing to read, so it starts in the editor.
   */
  const [preview, setPreview] = useState(draft.id !== null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  /** A neighbour to open after the user resolves a dirty draft, or null. */
  const [pendingNavigate, setPendingNavigate] = useState<Note | null>(null)
  /**
   * The sheet's size, restored from the last session.
   *
   * A note is routinely a few paragraphs, and the fixed 560x86vh sheet made the
   * body field the only place to read it — 88px of text behind a scrollbar. The
   * size is the user's, remembered across sessions, and clamped into whatever
   * window the composer happens to open in.
   */
  const sheet = useSheetSize()
  /** Unique per mounted sheet, so two composers can never share a description. */
  const hintId = useId()
  /** The draft as it was when the sheet opened, to decide whether it holds edits. */
  const initial = useRef(JSON.stringify(draft))
  const dirty = JSON.stringify(draft) !== initial.current
  /**
   * A successful save no longer closes the sheet, so the baseline has to move
   * with it: without this the footer kept saying "unsaved" right after saving.
   * It is reset on the STATUS EDGE (not whenever `status === 'saved'`), because
   * otherwise the first keystroke after a save would be measured against itself
   * and the next edit would look clean.
   */
  const previousStatus = useRef(status)
  useEffect(() => {
    if (status === 'saved' && previousStatus.current !== 'saved') initial.current = JSON.stringify(draft)
    previousStatus.current = status
  }, [status, draft])
  /** The reader hides the form fields without unmounting them. */
  const hiddenField: React.CSSProperties = { display: 'none' }

  /**
   * Close, asking first when there is unsaved work.
   *
   * Not a confirm() dialog: this is a modal we own, so the prompt is our own
   * sheet with an explicit "keep editing" escape.
   */
  const requestClose = (): void => {
    if (busy) return
    if (dirty) {
      setPendingNavigate(null)
      setConfirmDiscard(true)
      return
    }
    onCancel()
  }

  /**
   * Open a linked neighbour, asking first when the open draft would be lost.
   *
   * The relation chips are navigation, so they go through the same discard guard
   * as closing the sheet. A plain "close then open" would silently throw away the
   * text the user was editing in the note they are looking at.
   */
  const navigateRelated = (note: Note): void => {
    if (busy) return
    if (dirty) {
      setPendingNavigate(note)
      setConfirmDiscard(true)
      return
    }
    onNavigateRelated(note)
  }

  const save = (): void => {
    if (busy) return
    onSave()
  }

  /**
   * Turn the reader back into the writer on a double-click inside the rendered
   * note.
   *
   * This is the same gesture the canvas already uses for "open this note", so
   * double-clicking the preview is the natural second half of it: the reader
   * shows the note, and double-clicking the text it is showing takes you to the
   * source. The editor stays mounted while reading (see below), so switching
   * does not remount the textarea or lose the caret — the existing `wasHidden`
   * effect in `MarkdownEditor` restores focus on its own.
   *
   * A Markdown LINK in the body is deliberately excluded: it is already a
   * clickable element, and double-clicking it must not steal the click.
   */
  const enterEditor = (event: React.MouseEvent<HTMLElement>): void => {
    if (!preview) return
    if (event.target instanceof HTMLElement && event.target.closest('a') !== null) return
    setPreview(false)
  }

  return (
    <div className="skw-scrim" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) requestClose() }}>
      <div className="skw-sheet skw-sheet-composer" role="dialog" aria-modal="true" aria-label={draft.id ? t('edit') : t('new')}
        style={{ width: `${sheet.size.width}px`, height: `${sheet.size.height}px` }}
        onKeyDown={(event) => {
          if (event.repeat) return
          // An Escape that dismisses an IME candidate window must never also close
          // the sheet; the composition guard is what separates the two.
          if (isComposingEvent(event.nativeEvent)) return
          if (event.key === 'Escape') requestClose()
          // The shortcut belongs to the editor: there is nothing to save while
          // reading, and saving an untouched draft would be a pointless write.
          if (!preview && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            save()
          }
        }}>
        {/* The grip's keyboard contract as a real description. `title` is not
            an accessible description and is unreachable on touch, so the hint
            the sighted mouse user reads in a tooltip is also announced here. */}
        <p id={hintId} className="skw-sr-only">{t('resizeSheetHint')}</p>
        <div className="skw-sheet-head">
          {draft.id ? t('edit') : t('new')}
        </div>
        <div className="skw-sheet-body" data-fill="true" onDoubleClick={enterEditor}>
          {/* In preview the fields are HIDDEN, not swapped out: the body editor
              has to stay mounted (see below), and keeping every field mounted
              means switching back keeps the DOM — and any focus — intact. */}
          <input className="skw-input" value={draft.title} placeholder={t('titlePlaceholder')} maxLength={LIMITS.title}
            style={preview ? hiddenField : undefined}
            onChange={(event) => onChange({ title: event.target.value })} aria-label={t('titlePlaceholder')} />
          {preview && draft.title.trim() !== '' && <h3 className="skw-sheet-read-title">{draft.title}</h3>}
          {preview && (
            <div className="skw-preview-box skw-preview-fill" title={t('editorPreviewHint')}>
              {draft.body.trim() === '' ? <p className="skw-preview-empty">{t('bodyPlaceholder')}</p> : <Markdown source={draft.body} />}
            </div>
          )}
          {/* The editor stays MOUNTED while previewing, hidden by an inline
              `display:none`. Swapping it out of the tree (the old `preview ?
              ... : <MarkdownEditor/>`) remounted a controlled textarea, which
              throws its selection away: switching to preview and back landed the
              caret at the end of the note (measured caret 5 -> 11). A `hidden`
              attribute would not work either — `.skw-ed-root` sets
              `display:flex`, an author rule that beats the UA `[hidden]` sheet. */}
          <MarkdownEditor
            value={draft.body}
            fill
            hidden={preview}
            t={t}
            onChange={(body) => onChange({ body })}
            onSave={save}
            onEscape={requestClose}
            maxLength={LIMITS.body}
            placeholder={t('bodyPlaceholder')}
            label={t('bodyPlaceholder')}
            locale={locale.toLowerCase().startsWith('zh') ? 'zh' : 'en'}
            disabled={busy}
          />
          <input className="skw-input" value={draft.tags} placeholder={t('tagsPlaceholder')}
            style={preview ? hiddenField : undefined}
            onChange={(event) => onChange({ tags: event.target.value })} aria-label={t('tagsPlaceholder')} />
          {preview && draft.tags.trim() !== '' && <p className="skw-sheet-read-tags">{draft.tags}</p>}
          <div className="skw-sheet-row" style={preview ? hiddenField : undefined}>
            <div className="skw-swatches" role="group" aria-label={t('colorLabel')}>
              {SWATCHES.map((swatch) => (
                <button key={swatch.key} type="button" className="skw-swatch" data-on={draft.color === swatch.key}
                  style={{ background: swatch.css }} aria-label={swatch.key} aria-pressed={draft.color === swatch.key}
                  onClick={() => onChange({ color: swatch.key as NoteColor })} />
              ))}
            </div>
            <span className="skw-spacer" />
            <div className="skw-sizes" role="group" aria-label={t('widthLabel')}>
              {WIDTH_CYCLE.map((width) => (
                <button key={width} type="button" className="skw-size" data-on={draft.width === width}
                  aria-pressed={draft.width === width} onClick={() => onChange({ width })}>{t(`width_${width}`)}</button>
              ))}
            </div>
          </div>
          {draft.id !== null && (
            <div className="skw-related">
              <div className="skw-related-head">
                <span>{t('relatedNotes')}</span>
                <span className="skw-spacer" />
                <button className="skw-related-add" type="button" onClick={onAddRelated} disabled={busy}>
                  + {t('addRelated')}
                </button>
              </div>
              {related.length === 0 ? (
                <p className="skw-related-empty">{t('noRelated')}</p>
              ) : (
                <div className="skw-related-list">
                  {related.map(({ note, label }) => (
                    <span key={note.id} className="skw-related-chip" data-color={note.color}>
                      <button
                        className="skw-related-open"
                        type="button"
                        title={note.title || plainTextSummary(note.body, 80)}
                        onClick={() => navigateRelated(note)}
                      >
                        {note.title || plainTextSummary(note.body, 40)}
                      </button>
                      {label !== undefined && <span className="skw-related-label">{label}</span>}
                      <button
                        className="skw-related-remove"
                        type="button"
                        aria-label={t('disconnect')}
                        title={t('disconnect')}
                        onClick={() => onRemoveRelated(note)}
                        disabled={busy}
                      >×</button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          {/* The save failure belongs HERE: this is what the user is looking at
              while pressing Save, and the page banner is behind the scrim. */}
          {error !== '' && <p className="skw-error" role="alert">{error}</p>}
        </div>
        <div className="skw-sheet-foot">
          <span className="skw-hint" data-status={status}>
            {preview
              ? (status === 'saved' ? t('editorSaved') : '')
              : status === 'saving' ? t('editorSaving') : status === 'saved' ? t('editorSaved') : dirty ? t('editorUnsaved') : t('saveHint')}
          </span>
          <span className="skw-spacer" />
          {preview ? (
            <>
              <button className="skw-btn" type="button" onClick={requestClose} disabled={busy}>{t('close')}</button>
              <button className="skw-btn skw-btn-primary" type="button" onClick={() => setPreview(false)} disabled={busy}>{t('edit')}</button>
            </>
          ) : (
            <>
              <button className="skw-btn" type="button" onClick={requestClose} disabled={busy}>{t('cancel')}</button>
              {/* Preview lives here, at the right end beside Save, rather than
                  in the sheet head. Every action on the sheet is now in one
                  bottom row, so the reader/writer toggle never moves. */}
              <button className="skw-btn skw-btn-quiet" type="button" onClick={() => setPreview(true)} disabled={busy}>{t('editorPreview')}</button>
              <button className="skw-btn skw-btn-primary" type="button" onClick={save} disabled={busy}>{t('save')}</button>
            </>
          )}
        </div>
        {/* The resize grip. Draggable with a pointer, resizable from the
            keyboard (arrows grow/shrink, Shift takes a large step, 0 resets),
            and double-click restores the default — three ways in because a
            22px corner is not discoverable on its own. */}
        <div
          className="skw-sheet-grip"
          role="separator"
          aria-label={t('resizeSheet')}
          // A FOCUSABLE separator is a window-splitter widget, and ARIA requires
          // the value triple for one. `aria-valuetext` alone is not guaranteed to
          // be announced, so a screen reader could say "separator" with no size.
          // There is no honest `aria-orientation` for a two-axis corner, which is
          // why it is omitted rather than guessed.
          aria-valuenow={sheet.size.width}
          aria-valuemin={sheet.bounds.min.width}
          aria-valuemax={sheet.bounds.max.width}
          aria-valuetext={`${sheet.size.width}×${sheet.size.height}px`}
          aria-describedby={hintId}
          tabIndex={0}
          title={t('resizeSheetHint')}
          {...sheet.grip}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M9 1 1 9M9 5 5 9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
        </div>
      </div>
      {confirmDiscard && (
        <ConfirmDialog
          title={t('discardDraft')}
          message={t('discardDraft')}
          confirmLabel={t('discard')}
          cancelLabel={t('keepEditing')}
          busy={false}
          onConfirm={() => {
            setConfirmDiscard(false)
            const target = pendingNavigate
            setPendingNavigate(null)
            if (target !== null) onNavigateRelated(target)
            else onCancel()
          }}
          onCancel={() => { setConfirmDiscard(false); setPendingNavigate(null) }}
        />
      )}
    </div>
  )
}

/**
 * The destructive-confirmation sheet.
 *
 * It is a real modal for keyboards too: an accessible name, Escape to dismiss,
 * initial focus on Cancel (the safe action) and focus restored to whatever
 * opened it, so a keyboard user can never get trapped behind a delete prompt.
 */
export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string
  message: string
  confirmLabel: string
  cancelLabel: string
  busy: boolean
  onConfirm(): void
  onCancel(): void
}): JSX.Element {
  const cancelRef = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    const previous = typeof document === 'undefined' ? null : document.activeElement
    cancelRef.current?.focus()
    return () => {
      if (previous !== null && typeof (previous as HTMLElement).focus === 'function') (previous as HTMLElement).focus()
    }
  }, [])
  return (
    <div
      className="skw-scrim"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onCancel() }}
    >
      <div
        className="skw-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ width: 'min(420px, 100%)' }}
        onKeyDown={(event) => {
          if (event.repeat) return
          if (event.key === 'Escape' && !busy) {
            event.stopPropagation()
            onCancel()
          }
        }}
      >
        <div className="skw-sheet-head">{title}</div>
        <div className="skw-sheet-body">
          <p style={{ margin: 0 }}>{message}</p>
        </div>
        <div className="skw-sheet-foot">
          <span className="skw-spacer" />
          <button ref={cancelRef} className="skw-btn" type="button" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
          <button className="skw-btn skw-btn-danger" type="button" onClick={onConfirm} disabled={busy}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}

/** The card actions, in one stable object so `NoteCard` can be memoized. */
interface CardActions {
  edit(note: Note): void
  patch(note: Note, patch: NotePatch): void
  remove(note: Note): void
  resize(note: Note, width: NoteWidth): void
  drag(note: Note, event: React.PointerEvent<HTMLElement>): void
  /** Select the card (canvas only); a drag that moved suppresses this click. */
  select(note: Note): void
  /** Begin dragging a relation out of the card's edge handle. */
  linkDrag(note: Note, event: React.PointerEvent<HTMLElement>): void
  /** Open the note picker for a relation (handle click / keyboard fallback). */
  openLinkPicker(note: Note): void
}

/**
 * One note card.
 *
 * Memoized: the wall reconciles note objects by identity, so a mutation that
 * touches one note re-renders one card instead of every card on the wall. On
 * the canvas the card's world position is `left`/`top` and only the tilt is a
 * transform, so a drag can be a pure transform write and a drop is a `left`/`top`
 * update that lands exactly where the card already is.
 */
const NoteCard = memo(function NoteCard({
  note,
  index,
  surface,
  t,
  locale,
  actions,
  arrived = false,
  tone = 'normal',
  linkCount = 0,
}: {
  note: Note
  index: number
  surface: Surface
  t: Translate
  locale: string
  actions: CardActions
  /** True for one beat after the note was created, to play the arrival pop. */
  arrived?: boolean
  /** How the card paints relative to the current selection (canvas only). */
  tone?: NoteTone
  /** Number of associations this note has, surfaced in the accessible name. */
  linkCount?: number
}): JSX.Element {
  const layout = layoutOf(note, index)
  /**
   * The frontmatter problem this note carries, if any.
   *
   * `newer-schema:N` means a newer build wrote the file; anything else means the
   * block was malformed. Both keep the note visible, so the card flags it rather
   * than pretending the parsed defaults were the author's choice.
   */
  const metaIssue = note.metaError === undefined
    ? undefined
    : note.metaError.startsWith('newer-schema') ? 'newer' as const : note.metaError
  const style: React.CSSProperties = surface === 'canvas'
    ? {
      left: `${layout.x}px`,
      top: `${layout.y}px`,
      width: `${WIDTH_PX[layout.width]}px`,
      // The HEIGHT is the Host's own estimate, not a CSS max-height.
      //
      // This is what makes the packer's geometry exact: the collision check runs
      // on `estimateHeight`, so unless the rendered box is that same height, a
      // card whose content renders taller than its estimate overlaps its
      // neighbour — which is precisely the residual overlap this fixes (a code
      // block's padding and border are not something a line count can see).
      height: `${estimateHeight(note, layout.width)}px`,
      transform: `rotate(${layout.rotate}deg)`,
    }
    : {}
  return (
    <article
      className="skw-note"
      data-note-id={note.id}
      data-color={note.color}
      data-pinned={note.pinned}
      data-archived={note.archived}
      data-width={layout.width}
      data-arrived={arrived}
      data-tone={tone}
      style={style}
      // The visible relationship is a line, which a screen reader cannot see;
      // the degree is folded into the card's name so the graph is at least
      // announced. A keyboard path to the EDGES themselves is a later step.
      aria-label={linkCount > 0
        ? `${note.title || plainTextSummary(note.body, 60)}, ${t('linksCount', { count: linkCount })}`
        : note.title || plainTextSummary(note.body, 60)}
      tabIndex={0}
      onPointerDown={(event) => actions.drag(note, event)}
      onClick={(event) => {
        // A click on one of the card's own buttons is that button's business;
        // selecting on the way through would make every pin/archive click also
        // rearrange the wall's highlight state.
        if (surface !== 'canvas') return
        if (event.target instanceof HTMLElement && event.target.closest('button') !== null) return
        actions.select(note)
      }}
      onDoubleClick={() => actions.edit(note)}
      onKeyDown={(event) => {
        if (isComposingEvent(event)) return
        if ((event.key === 'l' || event.key === 'L') && !event.metaKey && !event.ctrlKey && !event.altKey) {
          event.preventDefault()
          actions.openLinkPicker(note)
          return
        }
        if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) {
          event.preventDefault()
          actions.edit(note)
        }
      }}
    >
      {/*
        Two stacked rows: the actions own the top-right row, the title owns the
        full-width row below it. Sharing one line made a long title wrap early
        because the buttons ate the right side of the row, and an absolute
        overlay covered the text outright. Each row is always rendered, so
        nothing reflows on hover.
      */}
      {/*
        The relation handle lives INSIDE the card because the canvas card clips
        its overflow (`overflow: hidden` keeps the body from spilling over the
        estimated height); a dot hanging outside would simply be cut off. It is
        invisible until hover/focus on pointer devices and always visible on
        touch, where there is no hover to reveal it.
      */}
      {surface === 'canvas' && (
        <button
          className="skw-link-handle"
          type="button"
          title={t('linkTo')}
          aria-label={t('linkTo')}
          onPointerDown={(event) => {
            event.stopPropagation()
            actions.linkDrag(note, event)
          }}
          onClick={(event) => {
            event.stopPropagation()
            actions.openLinkPicker(note)
          }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="7" cy="12" r="3.2" stroke="currentColor" strokeWidth="1.7" />
            <circle cx="17" cy="12" r="3.2" stroke="currentColor" strokeWidth="1.7" />
            <path d="M10.2 12h3.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </button>
      )}
      <div className="skw-note-bar">
        <span className="skw-note-dot" aria-hidden="true" />
        <span className="skw-spacer" />
        <div className="skw-note-tools">
          <button className="skw-icon-btn" type="button" title={note.pinned ? t('unpin') : t('pin')}
            data-on={note.pinned} aria-label={note.pinned ? t('unpin') : t('pin')}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => actions.patch(note, { pinned: !note.pinned })}>
            <span className="skw-pin" aria-hidden="true">{note.pinned ? '★' : '☆'}</span>
          </button>
          <button className="skw-icon-btn" type="button" title={t('resize')} aria-label={t('resize')}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => actions.resize(note, WIDTH_CYCLE[(WIDTH_CYCLE.indexOf(layout.width) + 1) % WIDTH_CYCLE.length] ?? 'md')}>⤢</button>
          <button className="skw-icon-btn" type="button" title={t('edit')} aria-label={t('edit')}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => actions.edit(note)}>✎</button>
          <button className="skw-icon-btn" type="button" title={note.archived ? t('restore') : t('archive')}
            aria-label={note.archived ? t('restore') : t('archive')}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => actions.patch(note, { archived: !note.archived })}>{note.archived ? '↩' : '▤'}</button>
          <button className="skw-icon-btn" type="button" title={t('delete')} aria-label={t('delete')}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => actions.remove(note)}>✕</button>
        </div>
      </div>
      {note.title !== '' && <div className="skw-note-head"><span className="skw-note-title">{note.title}</span></div>}
      <div className="skw-note-body is-clamped">
        <Markdown source={note.body} compact />
      </div>
      {note.tags.length > 0 && <div className="skw-note-tags">{note.tags.map((tag) => <span key={tag} className="skw-tag">#{tag}</span>)}</div>}
      <div className="skw-note-foot">
        <span>{formatTime(note.updatedAt, locale)}</span>
        <span className="skw-spacer" />
        {linkCount > 0 && (
          <span className="skw-note-links" title={t('linksCount', { count: linkCount })} aria-hidden="true">
            ↔ {linkCount}
          </span>
        )}
        {/*
          A note whose frontmatter could not be read keeps rendering with default
          attributes rather than disappearing. That fail-soft choice is only
          honest if the user can SEE that something is off, so the card carries a
          badge instead of silently showing the wrong colour or placement.
        */}
        {metaIssue !== undefined && (
          <span className="skw-note-badge" data-warn="true" title={metaIssue}>
            {metaIssue === 'newer' ? t('metaErrorNewer') : t('metaErrorBadge')}
          </span>
        )}
        {note.archived && <span className="skw-note-badge">{t('archive')}</span>}
        {note.pinned && <span className="skw-note-badge" aria-hidden="true">★ {t('pin')}</span>}
      </div>
    </article>
  )
})

/**
 * One row in the dense list view.
 *
 * The title line falls back to a PLAIN-TEXT digest of the body, not its first
 * raw line. A note beginning with `## Heading`, `- [ ] task` or `**bold**` used
 * to show that Markdown syntax verbatim in the list, which read as noise in the
 * one place the user is scanning for a title.
 */
function NoteRow({ note, t, locale, linkCount = 0, onEdit }: { note: Note; t: Translate; locale: string; linkCount?: number; onEdit(note: Note): void }): JSX.Element {
  const summary = plainTextSummary(note.body, 80)
  return (
    <button className="skw-row" type="button" data-color={note.color} data-archived={note.archived} onClick={() => onEdit(note)}>
      <span className="skw-row-dot" aria-hidden="true" />
      <span className="skw-row-title">{note.title || summary}</span>
      {note.tags.length > 0 && <span className="skw-row-tags">{note.tags.map((tag) => `#${tag}`).join(' ')}</span>}
      <span className="skw-spacer" />
      {linkCount > 0 && <span className="skw-row-link" title={t('linksCount', { count: linkCount })} aria-hidden="true">↔ {linkCount}</span>}
      {note.pinned && <span className="skw-row-badge" aria-hidden="true">★</span>}
      <span className="skw-row-time">{formatTime(note.updatedAt, locale)}</span>
    </button>
  )
}

/** The wall page mounted into the `main` slot. */
export function WallPage({ api, locale, t }: WallPageProps): JSX.Element {
  const [notes, setNotes] = useState<Note[]>([])
  /**
   * The wall's association graph, as read with the notes.
   *
   * Replaced wholesale on every snapshot rather than reconciled by identity:
   * edges are small, and the Host already returns them sorted and deduped. The
   * canvas filters them to visible notes before drawing.
   */
  const [links, setLinks] = useState<Link[]>([])
  /** What is selected on the canvas; see {@link Selection}. */
  const [selection, setSelection] = useState<Selection>(null)
  /** The note whose "Link to…" picker is open, if any. */
  const [linkPicker, setLinkPicker] = useState<Note | null>(null)
  /**
   * Connection mode: while on, a drag that starts anywhere on a card draws a
   * relation instead of moving the card. The handle and Shift+drag stay
   * available without the mode, but a 22px target is easy to miss; this makes
   * the gesture usable from the card body and gives the wall a visible hint.
   */
  const [linkMode, setLinkMode] = useState(false)
  /**
   * The wall's real composition, as counted by the Host.
   *
   * Kept as its own state rather than derived from `notes`: `notes` holds what
   * the last request returned, and the default request EXCLUDES archived notes.
   * Deriving the archived count from it reported zero on every normal wall, so
   * the tally read "14 notes · 0 archived" on a wall holding eight.
   */
  const [counts, setCounts] = useState<WallCounts>({ total: 0, live: 0, archived: 0 })
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('pinned')
  const [view, setView] = useState<ViewMode>('canvas')
  const [query, setQuery] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [draftError, setDraftError] = useState('')
  /** The composer's save state, shown beside the buttons the user is pressing. */
  const [draftStatus, setDraftStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
  /** Absolute directory the notes live in, disclosed so the user can find them. */
  const [notesDir, setNotesDir] = useState('')
  const [confirming, setConfirming] = useState<'clear' | Note | null>(null)
  /** Zoom is state because the readout is rendered; pan is not (see below). */
  const [zoom, setZoom] = useState(1)
  /** Bumped when the canvas remounts or the wall goes from empty to populated. */
  const [viewportTick, setViewportTick] = useState(0)
  /** The quick-capture field at the wall's centre. */
  const [capture, setCapture] = useState('')
  /** The note that just arrived, so it can play its arrival animation once. */
  const [arrivedId, setArrivedId] = useState<string | null>(null)
  /** Whether the dock's overflow menu is open (sort, archive options). */
  const [menuOpen, setMenuOpen] = useState(false)
  // Re-render on locale switch: relative times and copy are read from the
  // active locale, so the page must observe the locale revision.
  const [, setLocaleRevision] = useState(0)
  const alive = useRef(true)
  const life = useRef(new AbortController())
  const sequence = useRef(0)
  /** Synchronous write fence: React state is too late for same-tick events. */
  const inFlight = useRef(false)
  /**
   * The mutation queue.
   *
   * Every write chains onto this, so two writes issued in one tick run in the
   * order the user performed them instead of one being discarded (see
   * {@link mutate}).
   */
  const queue = useRef<Promise<void>>(Promise.resolve())
  /** The Host's directory fingerprint as last observed, for the background refresh. */
  const revision = useRef(0)
  /**
   * Whether the composer sheet is mounted right now.
   *
   * Read synchronously from a mutation's failure path, where the `draft` state
   * would still be the pre-flush value.
   */
  const draftOpen = useRef(false)
  /**
   * The canvas node.
   *
   * A ref rather than state, mirrored by a callback ref so the wheel listener can
   * be bound exactly when the node is created: the canvas does not exist while
   * the wall is still loading, and an effect-based binding attached to `null` and
   * then silently never retried.
   */
  const viewportRefCurrent = useRef<HTMLDivElement | null>(null)
  const worldRef = useRef<HTMLDivElement | null>(null)
  /** The centrepiece overlay, measured to derive the world-space reserve. */
  const centreRef = useRef<HTMLDivElement | null>(null)
  /** The dock's overflow menu, so a click outside it can close it. */
  const menuRef = useRef<HTMLDivElement | null>(null)
  /** The dock itself, measured so the camera frames the wall above it. */
  const dockRef = useRef<HTMLDivElement | null>(null)
  /** Detaches the wheel listener bound to the current canvas node. */
  const detachWheel = useRef<(() => void) | null>(null)

  /**
   * The camera.
   *
   * Zoom lives in React state (the percentage readout renders from it); pan does
   * not, because nothing in the tree depends on it. Both are mirrored here so
   * the imperative pointer loop and the style writer always read the truth.
   */
  const camera = useRef({ zoom: 1, panX: 0, panY: 0 })
  /**
   * A pending "frame the whole wall" request.
   *
   * Consumed by the camera layout effect against the CURRENT `wallBounds`, which
   * is why every request is issued only after the data it depends on has been
   * committed (see `tidyWall`, which sequences its own refit after the write).
   */
  const centreRequest = useRef(true)
  /**
   * Set when the next committed note list must be framed.
   *
   * Tidy issues this BEFORE the write and it is consumed by an effect that runs
   * after the reconcile has committed, so `fitWall` sees the placements tidy
   * actually produced. Requesting a fit at the call site framed the pre-tidy
   * wall, and the tidied one then opened overflowing at 100%.
   */

  /**
   * The live drag.
   *
   * Kept entirely in refs: React state is far too slow for a pointer loop (a
   * state write per move re-renders the whole wall and drops frames), and the
   * node, its geometry and the current offset are all needed on every event.
   * The card is moved by writing one `transform` on the element itself.
   */
  const drag = useRef<{
    id: string
    /** The note itself, so the drop can test its footprint against the reserve. */
    note: Note
    pointerId: number
    /** The card element being dragged, captured once at pointerdown. */
    node: HTMLElement | null
    startX: number
    startY: number
    originX: number
    originY: number
    /** The card's own rotation, so a drag keeps its tilt instead of flattening. */
    rotate: number
    width: NoteWidth
    moved: boolean
    /** Whether the browser pointer is captured, so cleanup knows to release. */
    captured: boolean
    /** Pending animation frame, coalescing several pointermoves into one paint. */
    frame: number
    /** Latest pointer position, in client coordinates. */
    lastX: number
    lastY: number
  } | null>(null)

  /** The live canvas pan, kept in a ref for the same reason as the drag. */
  const pan = useRef<{
    pointerId: number
    startX: number
    startY: number
    originX: number
    originY: number
    node: HTMLElement | null
    frame: number
    lastX: number
    lastY: number
  } | null>(null)

  /**
   * A click that must not also change the selection.
   *
   * A drag ends with a `pointerup`, and the browser then dispatches a `click` on
   * the same element. Without a one-shot guard, releasing a card after moving it
   * would select it as well — or, on empty paper, clear the selection the user
   * just made by panning. The flags are cleared on the next task.
   */
  const ignoreCardClick = useRef(false)
  const ignoreCanvasClick = useRef(false)
  /** A handle drag is not a handle click; the trailing click must not open the picker. */
  const ignoreHandleClick = useRef(false)
  /** Mirrors `linkMode` for the window-level key handler and card actions. */
  const linkModeRef = useRef(false)
  /** The live association drag (handle, Shift+drag, or a drag in link mode). */
  const linkDrag = useRef<{
    pointerId: number
    fromId: string
    fromBox: EdgeBox
    startX: number
    startY: number
    lastX: number
    lastY: number
    moved: boolean
    targetId: string | null
    /** Pending paint coalesced into one animation frame. */
    frame: number
    node: HTMLElement | null
  } | null>(null)
  /** The always-mounted dashed preview line; written imperatively, never state. */
  const pendingSvgRef = useRef<SVGSVGElement | null>(null)
  const pendingPathRef = useRef<SVGPathElement | null>(null)
  /** Latest card geometry, for target snapping inside the pointer loop. */
  const cardBoxesRef = useRef<ReadonlyMap<string, EdgeBox>>(new Map())

  /**
   * The latest mutation runner for the pointer loop.
   *
   * Assigned on every render rather than through an effect: the drop handler
   * can fire in the same task as a render, and an effect assignment would still
   * be holding the previous closure (which captured a stale note list).
   */
  const live = useRef({ mutate: (_run: () => Promise<Note[] | string[] | void>): void => {} })
  live.current.mutate = (run) => { void mutate(run) }

  const activeLocale = locale.getSnapshot().active
  // A mode belongs to the canvas; leaving it (grid/list) drops the mode so a
  // later return does not silently turn every card drag into a relation drag.
  linkModeRef.current = linkMode && view === 'canvas'
  // Leaving the canvas drops the mode explicitly; otherwise returning to it
  // would silently reactivate a mode the user had forgotten about.
  useEffect(() => {
    if (view !== 'canvas' && linkMode) setLinkMode(false)
  }, [view, linkMode])

  // Mirror the sheet's presence into a ref every render: a mutation's failure
  // handler runs from a promise callback, where the React state it captured is
  // already stale.
  draftOpen.current = draft !== null

  /**
   * A note's stable index for the derived preview position.
   *
   * The preview position is derived from the note's index, so that index MUST
   * come from the unfiltered snapshot: keying it off the filtered list made a
   * legacy (never-placed) note jump sideways as soon as the user typed in the
   * search box or toggled archived, because removing one earlier note shifted
   * every later index.
   */
  const stableIndex = useMemo(() => {
    const map = new Map<string, number>()
    notes.forEach((note, index) => map.set(note.id, index))
    return map
  }, [notes])

  const indexOf = (note: Note): number => stableIndex.get(note.id) ?? 0

  // Track locale switches so relative times and copy re-render without a reload.
  useEffect(() => {
    const unsubscribe = locale.subscribe(() => {
      if (alive.current) setLocaleRevision((value) => value + 1)
    })
    return unsubscribe
  }, [locale])

  // An open dock menu closes on Escape or on a press anywhere else. A menu that
  // only closes by pressing its own trigger is a trap on a canvas: the user's
  // next click is usually "get me back to the wall".
  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: PointerEvent): void => {
      const node = menuRef.current
      if (node !== null && event.target instanceof Node && node.contains(event.target)) return
      setMenuOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  /**
   * Refetch the wall.
   *
   * `clearError` defaults to true for a fresh user-initiated load; the
   * reconcile after a mutation passes false so a successful refetch does not
   * erase the error that mutation just reported.
   */
  const reload = useMemo(() => async (options: { includeArchived: boolean; sort: Sort; clearError?: boolean }): Promise<boolean> => {
    const seq = ++sequence.current
    setLoading(true)
    try {
      const snapshot = await api.list(options.includeArchived, options.sort, life.current.signal)
      if (alive.current && seq === sequence.current) {
        setNotes((previous) => reconcileNotes(previous, snapshot.notes))
        // The graph rides on the same snapshot as the notes, so the curves and
        // the cards they attach to can never describe two different moments.
        setLinks(snapshot.links)
        // The Host's counts are authoritative and are stored even when they
        // arrive alongside a filtered page of notes, which is the whole point:
        // the archived number must be right while the archive is HIDDEN.
        setCounts(snapshot.counts)
        // Remember what the Host said, so the background poll can tell "nothing
        // changed" from "something changed" without refetching the whole wall.
        // It is recorded HERE, from the very read that was rendered: recording it
        // before the reload succeeds would make a failed background refresh look
        // like "already up to date" and skip the retry.
        if (snapshot.revision > 0) revision.current = snapshot.revision
        if (snapshot.notesDir !== '') setNotesDir(snapshot.notesDir)
        if (options.clearError !== false) setError('')
        return true
      }
      return false
    } catch (cause) {
      if (alive.current && seq === sequence.current && !life.current.signal.aborted) setError(errorText(cause, t))
      return false
    } finally {
      if (alive.current && seq === sequence.current) setLoading(false)
    }
  }, [api, t])

  // The archived filter is useless without archived records, so it implies
  // `includeArchived` regardless of the "show archived" toggle. This also makes
  // the archived count (and therefore the clear-archive action) real on a
  // normal wall.
  const includeArchived = showArchived || filter === 'archived'

  useEffect(() => {
    alive.current = true
    life.current = new AbortController()
    void reload({ includeArchived, sort })
    return () => {
      alive.current = false
      life.current.abort()
      sequence.current += 1
    }
  }, [reload, includeArchived, sort])

  /**
   * Refresh when the wall may have changed OUTSIDE this component.
   *
   * The wall used to refetch only after its own mutations, so a note written by
   * the agent tool — or by a second window — never appeared until the user
   * happened to toggle a filter. Three cheap triggers close that gap, and each
   * one is gated so a refresh can never interrupt someone mid-edit:
   *
   * - `window.focus` and `visibilitychange` cover the common "came back to the
   *   tab" case for free;
   * - a slow interval covers a wall left visible while an agent works;
   * - every trigger asks for the REVISION only, and an unchanged revision leaves
   *   React state completely untouched. That is what makes polling safe with an
   *   open editor: nothing re-renders, so no composition is disturbed.
   */
  useEffect(() => {
    let timer = 0
    const check = async (): Promise<void> => {
      if (!alive.current || life.current.signal.aborted) return
      // A hidden tab and an in-flight mutation both mean "do not disturb".
      if (typeof document !== 'undefined' && document.hidden) return
      if (inFlight.current) return
      try {
        const next = await api.revision(life.current.signal)
        if (!alive.current) return
        // `-1` means the Host could not answer with a fingerprint; refetching is
        // the safe interpretation, but only when nothing else is happening.
        //
        // The new value is NOT stored here. `reload` records the revision of the
        // snapshot it actually rendered, so a failed background refresh leaves the
        // old value in place and the next trigger retries instead of treating the
        // wall as up to date.
        if (next === -1 || next !== revision.current) {
          await reload({ includeArchived, sort, clearError: false })
        }
      } catch {
        // A background refresh failing is not worth an error banner: the wall
        // still shows what it last knew, and the next trigger tries again.
      }
    }
    const onFocus = (): void => { void check() }
    const onVisible = (): void => { if (!document.hidden) void check() }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    timer = window.setInterval(() => { void check() }, REFRESH_MS)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
      window.clearInterval(timer)
    }
  }, [api, reload, includeArchived, sort])

  /**
   * Run one mutation, reconcile with the Host, and surface a failure inline.
   *
   * The reload runs on BOTH outcomes: a rejected request may still have written
   * something (a batch that failed midway), and the wall must never keep
   * showing a snapshot the Host no longer has.
   *
   * Mutations are QUEUED, not dropped. Dropping was a real defect: a drag that
   * landed while another write was in flight was discarded after its optimistic
   * placement had already been painted, so the card sat at the drop point until
   * the next reload snapped it back with no explanation. A serial queue keeps
   * the ordering the user performed and guarantees every write is attempted.
   */
  function mutate(run: () => Promise<Note[] | string[] | void>): Promise<boolean> {
    queue.current = queue.current.then(async () => {
      if (!alive.current) return
      inFlight.current = true
      setBusy(true)
      setError('')
      try {
        await run()
      } catch (cause) {
        if (alive.current && !life.current.signal.aborted) {
          const message = errorText(cause, t)
          // While the composer sheet is open its scrim covers the page banner, so
          // a failure has to be shown INSIDE the sheet. Putting it only on the
          // page made pressing Save look like a no-op.
          if (draftOpen.current) {
            setDraftError(message)
            setDraftStatus('failed')
          } else {
            setError(message)
          }
        }
      } finally {
        if (alive.current) {
          await reload({ includeArchived, sort, clearError: false }).catch(() => {})
          setBusy(false)
        }
        inFlight.current = false
      }
    })
    return queue.current.then(() => true, () => false)
  }

  /**
   * Tidy the wall, then frame what it produced.
   *
   * The refit is sequenced HERE rather than through a render effect: `mutate`
   * resolves after its own reload, so when it returns the new placements are
   * already in state. Waiting one frame then lets the browser lay them out before
   * `fitWall` measures them; a fit issued any earlier measured the pre-tidy wall,
   * which is why the tidied wall kept opening overflowing at 100%.
   *
   * Tidy packs against the DOCUMENTED reserve, not against `centreReserve()`.
   * That call reports the painted HUD box at the CURRENT zoom, which is the right
   * answer for "keep this one new card out of the way" but the wrong one for a
   * repack: tidy then refits the camera, and a reserve derived from the zoom the
   * user happened to be at would make the packed result depend on the camera
   * state. Worse, it feeds back — a bigger reserve makes a bigger wall, which
   * frames at a lower zoom, which reports an even bigger reserve. The constant is
   * the stable choice, and `arrangeLayouts` anchors the contour at the origin
   * anyway, so only the half-extents were ever used here.
   */
  async function tidyWall(group = false): Promise<void> {
    const ran = await mutate(async () => {
      await api.arrange(life.current.signal, group ? { centreReserve: CENTRE_RESERVE, group: true } : { centreReserve: CENTRE_RESERVE })
    })
    if (!ran) return
    await new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()) })
    if (!alive.current) return
    centreRequest.current = true
    setViewportTick((value) => value + 1)
  }

  function openComposer(note?: Note): void {
    setDraftError('')
    setDraftStatus('idle')
    setDraft(note
      ? { id: note.id, title: note.title, body: note.body, tags: formatTags(note.tags), color: note.color, width: layoutOf(note, 0).width }
      : { id: null, title: '', body: '', tags: '', color: 'yellow', width: 'md' })
  }

  async function saveDraft(): Promise<void> {
    if (!draft || inFlight.current) return
    /**
     * The body is sent VERBATIM.
     *
     * It used to be `.trim()`ed here, which silently rewrote the user's text:
     * trailing blank lines are paragraph breaks, and a leading 4-space indent is
     * a code block, so trimming changed what the note RENDERS as — and because
     * every save resends the whole body, editing only the title rewrote it too.
     * The store's own contract is explicit that a body is never trimmed
     * (`normalizeBody` / `normalizeBodyForUpdate` in src/store.ts), so the
     * Client must not pre-trim either.
     */
    const body = draft.body
    /**
     * Only a NEW note needs content.
     *
     * `create` refuses an empty body, but `update` deliberately allows one: the
     * store documents clearing a card back to a title-only note as a legitimate
     * edit. Rejecting it here left the editor unable to save at all, with the old
     * text still on disk — the exact failure the store was changed to avoid.
     */
    if (draft.id === null && body.trim() === '') {
      setDraftError(t('emptyBody'))
      setDraftStatus('failed')
      return
    }
    setDraftError('')
    setDraftStatus('saving')
    // Fence the save synchronously: `mutate` flips `inFlight` only when its
    // queued microtask starts, which is too late to stop a second keydown in
    // the same tick from queueing a duplicate create/update.
    inFlight.current = true
    await mutate(async () => {
      const tags = parseTags(draft.tags)
      if (draft.id === null) {
        const note = await api.create(
          { body, title: draft.title.trim(), tags, color: draft.color },
          life.current.signal,
          { centreReserve: centreReserve() },
        )
        /**
         * Honour the width the user picked while composing.
         *
         * `NoteInput` carries no width, so the Host places a new note at the
         * preset its id hashes to. The composer's S/M/L buttons were therefore
         * silently ignored on create — the user chose a size and nothing
         * happened. Width lives in the placement, so it is applied through
         * `move`, exactly like an edit does.
         *
         * A Host that answers with no placement is still handled: the position is
         * derived from the note's index, so `layoutOf` is the same value the card
         * renders at, and moving to it with the chosen width is a no-op for the
         * position and a real change for the size.
         */
        const placed = note.layout ?? layoutOf(note, notes.length)
        if (placed.width !== draft.width) {
          await api.move(note.id, { ...placed, width: draft.width }, life.current.signal)
        }
        arrival.current = { id: note.id, token: Date.now() }
        setArrivedId(note.id)
        // A CREATE still closes: the note has just landed on the wall, and the
        // arrival animation is the confirmation. An EDIT stays open below.
        setDraft(null)
        setDraftStatus('idle')
      } else {
        await api.update(draft.id, { body, title: draft.title.trim(), tags, color: draft.color }, life.current.signal)
        // A width change is a placement change, so it goes through `move`
        // rather than the content patch (which must not bump `updatedAt`).
        const current = notes.find((note) => note.id === draft.id)
        if (current !== undefined) {
          const layout = layoutOf(current, stableIndex.get(current.id) ?? 0)
          if (layout.width !== draft.width) await api.move(current.id, { ...layout, width: draft.width }, life.current.signal)
        }
        /**
         * Saving an EDITED note leaves the sheet open.
         *
         * Closing it made a save feel like leaving: the sheet vanished, the card
         * behind it re-rendered, and checking the result meant reopening the note
         * — so a second thought meant a second full round trip. The draft is kept
         * (the composer resets its "unsaved" baseline when it sees `saved`) and
         * the sheet stays exactly where it was.
         */
        setDraftStatus('saved')
      }
    })
  }

  /**
   * Create one relation from an explicit target (the picker).
   *
   * The optimistic edge makes the curve appear before the Host round trip; the
   * reload that `mutate` always runs reconciles the real graph, including the
   * idempotent case where the edge already existed.
   */
  function createLink(from: Note, to: Note): void {
    setLinkPicker(null)
    // Selecting the source afterwards shows the new relationship immediately:
    // its neighbour lights up and everything else recedes.
    setSelection({ kind: 'note', id: from.id })
    const key = edgeKey(from.id, to.id)
    setLinks((previous) => previous.some((link) => edgeKey(link.from, link.to) === key)
      ? previous
      : [...previous, { from: from.id, to: to.id }])
    void mutate(async () => { await api.link(from.id, to.id, undefined, life.current.signal) })
  }

  /**
   * Remove one relation and clear the selection immediately.
   *
   * The optimistic removal is what makes "Disconnect" feel instant; the reload
   * that follows restores the edge if the Host refused the write.
   */
  function disconnectLink(link: Link): void {
    const key = edgeKey(link.from, link.to)
    setLinks((previous) => previous.filter((candidate) => edgeKey(candidate.from, candidate.to) !== key))
    setSelection(null)
    void mutate(async () => { await api.unlink(link.from, link.to, life.current.signal) })
  }

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return notes.filter((note) => {
      if (filter === 'archived' && !note.archived) return false
      if (filter === 'pinned' && !note.pinned) return false
      if (filter === 'all' && note.archived && !showArchived) return false
      if (needle === '') return true
      return `${note.title} ${note.body} ${note.tags.join(' ')}`.toLowerCase().includes(needle)
    })
  }, [notes, filter, query, showArchived])

  /**
   * How many notes are archived, across the WHOLE wall.
   *
   * Read from the Host's counts, never from `notes`. `notes` is a projection of
   * the last request, and the default request asks for live notes only — so
   * `notes.filter(n => n.archived).length` is structurally 0 on a normal wall.
   * That was the defect: a wall with an archive reported "0 archived", and the
   * clear-archive action, gated on this number, never appeared at all.
   */
  const archivedCount = counts.archived

  /**
   * The edges that can be drawn: both endpoints are on screen.
   *
   * A relation to an archived or filtered-out note is kept in the data (the Host
   * prunes only deleted notes) but has no geometry, and an edge with one missing
   * endpoint would be a dangling line. Filtering here keeps the layer itself
   * simple and makes the rule explicit.
   */
  const visibleLinks = useMemo(() => {
    const ids = new Set(visible.map((note) => note.id))
    return links.filter((link) => ids.has(link.from) && ids.has(link.to))
  }, [links, visible])

  /**
   * The geometry of every visible card, keyed by id.
   *
   * Built from the SAME effective layout (`layoutOf`) and the same height
   * estimate the cards render with, so a curve always meets the border it looks
   * like it meets. Notes are reconciled by identity, so this only recomputes
   * when a card actually moved or its text changed.
   */
  const cardBoxes = useMemo(() => {
    const boxes = new Map<string, EdgeBox>()
    for (const note of visible) {
      boxes.set(note.id, cardBoxOf(note, layoutOf(note, stableIndex.get(note.id) ?? 0)))
    }
    return boxes
  }, [visible, stableIndex])
  // Mirrored for the pointer loop, which must not depend on render closures.
  cardBoxesRef.current = cardBoxes

  /**
   * How many relations each note has, for the accessible card name.
   *
   * Deliberately the WHOLE graph, not just visible edges: the number describes
   * the note, and a screen-reader user should not lose a relation merely because
   * the archive filter currently hides its other end.
   */
  const linkDegrees = useMemo(() => {
    const degrees = new Map<string, number>()
    for (const link of links) {
      degrees.set(link.from, (degrees.get(link.from) ?? 0) + 1)
      degrees.set(link.to, (degrees.get(link.to) ?? 0) + 1)
    }
    return degrees
  }, [links])

  /** Short names for edge endpoints, so a focused SVG path announces a relation. */
  const noteTitles = useMemo(() => {
    const titles = new Map<string, string>()
    for (const note of notes) titles.set(note.id, note.title || plainTextSummary(note.body, 40))
    return titles
  }, [notes])

  /**
   * The relation neighbourhood of the note currently open in the composer.
   *
   * Only notes present in the loaded projection are offered: a neighbour hidden
   * by the archive filter has no card to navigate to, and the graph read already
   * knows the id. New drafts have no id yet, so the block is simply absent.
   */
  const draftId = draft === null ? null : draft.id
  const relatedForDraft = useMemo<RelatedNote[]>(() => {
    if (draftId === null) return []
    const byId = new Map(notes.map((note) => [note.id, note]))
    const seen = new Set<string>()
    const result: RelatedNote[] = []
    for (const link of links) {
      const other: string | null = link.from === draftId ? link.to : link.to === draftId ? link.from : null
      if (other === null || other === draftId || seen.has(other)) continue
      const note = byId.get(other)
      if (note === undefined) continue
      seen.add(other)
      result.push(link.label === undefined ? { note } : { note, label: link.label })
    }
    return result.sort((left, right) => (left.note.id < right.note.id ? -1 : left.note.id > right.note.id ? 1 : 0))
  }, [draftId, links, notes])

  /** Open a linked neighbour in the composer (the Composer handles dirty drafts). */
  function openRelatedNote(note: Note): void {
    openComposer(note)
  }

  /** Put the note currently in the composer into the association picker. */
  function addRelatedFromComposer(): void {
    if (draftId === null) return
    const source = notes.find((note) => note.id === draftId)
    if (source !== undefined) setLinkPicker(source)
  }

  /** Remove one of the open note's relations, optimistically. */
  function removeRelatedFromComposer(target: Note): void {
    if (draftId === null) return
    const key = edgeKey(draftId, target.id)
    setLinks((previous) => previous.filter((link) => edgeKey(link.from, link.to) !== key))
    void mutate(async () => { await api.unlink(draftId, target.id, life.current.signal) })
  }

  /**
   * The selected note, clamped to what is visible.
   *
   * Kept derived (rather than copied into state) so a filter, an external delete
   * or a reload cannot leave the selection pointing at a card that is gone; the
   * effect below removes the stale selection itself on the next commit.
   */
  const selectedNoteId = selection?.kind === 'note' && visible.some((note) => note.id === selection.id)
    ? selection.id
    : null
  /** The selected edge, matched by its undirected key and only among visible edges. */
  const selectedLink = useMemo(() => {
    if (selection?.kind !== 'link') return null
    return visibleLinks.find((link) => edgeKey(link.from, link.to) === selection.key) ?? null
  }, [selection, visibleLinks])

  /**
   * The ONE-HOP neighbourhood of the selection.
   *
   * For a selected note: the notes on the other end of its visible edges. For a
   * selected edge: its two endpoints. Archived/filtered-out notes are absent
   * from `visibleLinks`, so they cannot keep the rest of the wall dimmed while
   * they are hidden.
   */
  const relatedIds = useMemo(() => {
    const related = new Set<string>()
    if (selectedNoteId !== null) {
      for (const link of visibleLinks) {
        if (link.from === selectedNoteId) related.add(link.to)
        else if (link.to === selectedNoteId) related.add(link.from)
      }
    } else if (selectedLink !== null) {
      related.add(selectedLink.from)
      related.add(selectedLink.to)
    }
    return related
  }, [selectedNoteId, selectedLink, visibleLinks])

  /**
   * Whether the rest of the wall should recede.
   *
   * A selected note with NO visible neighbours does not dim anything: clicking
   * an isolated card would otherwise turn the whole wall grey and read as a
   * broken state. A selected edge always dims the rest — its endpoints are
   * necessarily visible.
   */
  const relatedVisible = selectedLink !== null || (selectedNoteId !== null && relatedIds.size > 0)
  const focusKey = selectedLink === null ? null : edgeKey(selectedLink.from, selectedLink.to)

  /** The tone one card paints in, given the current selection. */
  const toneOf = (noteId: string): NoteTone => {
    if (selectedLink !== null) {
      return noteId === selectedLink.from || noteId === selectedLink.to ? 'related' : 'dim'
    }
    if (selectedNoteId !== null) {
      if (noteId === selectedNoteId) return 'focus'
      if (relatedIds.has(noteId)) return 'related'
      return relatedVisible ? 'dim' : 'normal'
    }
    return 'normal'
  }

  // A selection that a filter, a search or an external delete removed must not
  // keep a stale card dimming the wall. This runs after the commit that hid it,
  // so it never fights the render that produced the new list.
  useEffect(() => {
    if (selection === null) return
    if (selection.kind === 'note') {
      if (!visible.some((note) => note.id === selection.id)) setSelection(null)
      return
    }
    if (!visibleLinks.some((link) => edgeKey(link.from, link.to) === selection.key)) setSelection(null)
  }, [selection, visible, visibleLinks])

  // Selection is a canvas affordance; the grid and list are for reading and
  // editing, where dimming cards would only make text harder to read.
  useEffect(() => {
    if (view !== 'canvas' && selection !== null) setSelection(null)
  }, [view, selection])

  // Escape clears the selection. The sheet's own Escape handler still runs (it
  // is wired to the dialog), but a key typed into an input must never reach the
  // canvas rule — otherwise pressing Escape while renaming a note would look
  // like it did nothing.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      if (event.target instanceof HTMLElement) {
        if (event.target.closest('input, textarea, [contenteditable="true"], .skw-scrim') !== null) return
      }
      setSelection(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Delete/Backspace removes the selected edge. Inputs and the open sheet keep
  // their own editing keys; only a canvas-level selection responds.
  useEffect(() => {
    if (selectedLink === null) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return
      if (event.target instanceof HTMLElement) {
        if (event.target.closest('input, textarea, [contenteditable="true"], .skw-scrim') !== null) return
      }
      event.preventDefault()
      const target = selectedLink
      const key = edgeKey(target.from, target.to)
      setLinks((previous) => previous.filter((link) => edgeKey(link.from, link.to) !== key))
      setSelection(null)
      live.current.mutate(async () => { await api.unlink(target.from, target.to, life.current.signal) })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedLink, api])

  /**
   * The greeting above the capture field.
   *
   * Time-aware and localized, because the wall's centre is the first thing a
   * user sees and a static "Sticky wall" there reads as a header, not as an
   * invitation to write something down.
   */
  const greeting = useMemo(() => {
    const hour = new Date().getHours()
    const key = hour < 5 ? 'greetNight' : hour < 12 ? 'greetMorning' : hour < 18 ? 'greetAfternoon' : 'greetEvening'
    return t(key)
    // The locale revision is observed through `activeLocale`, so switching the
    // GUI language recomputes this copy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, activeLocale])

  /** What an empty view says, depending on why it is empty. */
  const emptyCopy = filter === 'archived'
    ? t('emptyArchived')
    : query.trim() !== ''
      ? t('noResults')
      // The wall may be empty because every note is archived. That is not "no
      // notes yet": the notes exist and there is a way back to them, so saying
      // otherwise hid both facts. `counts.total` is the Host's whole-wall count.
      : counts.total > 0 && counts.archived === counts.total
        ? t('emptyAllArchived')
        : t('empty')

  /**
   * The centre of the visible wall, in world coordinates.
   *
   * This is what the camera opens on and what "reset view" returns to, so the
   * wall reads as a composition with a middle rather than as a document that
   * happens to start at a corner.
   */
  const wallBounds = useMemo(() => {
    let minX = Number.POSITIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    let sumX = 0
    let sumY = 0
    let count = 0
    for (const note of visible) {
      const layout = layoutOf(note, indexOf(note))
      const width = WIDTH_PX[layout.width]
      const height = estimateHeight(note, layout.width)
      const box = rotatedExtent(width, height, layout.rotate)
      const centreX = layout.x + width / 2
      const centreY = layout.y + height / 2
      minX = Math.min(minX, centreX - box.width / 2)
      maxX = Math.max(maxX, centreX + box.width / 2)
      minY = Math.min(minY, centreY - box.height / 2)
      maxY = Math.max(maxY, centreY + box.height / 2)
      sumX += centreX
      sumY += centreY
      count += 1
    }
    if (count === 0) return { centre: { x: 0, y: 0 }, width: 0, height: 0 }
    return {
      // The bounding box's middle, not the centroid: "frame the whole wall" means
      // the wall's outer edges are equidistant from the viewport edges, and only
      // the box middle guarantees that. A lopsided two-card wall has a centroid
      // far from its visual middle, which left one card half off screen.
      centre: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
      width: maxX - minX,
      height: maxY - minY,
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, stableIndex])

  const wallCentre = wallBounds.centre

  /**
   * The live wall bounds, mirrored for `fitWall`.
   *
   * `fitWall` is a `useCallback` closed over `wallBounds`; a fit requested from
   * an effect that runs in the same commit as a `setNotes` still sees the PREVIOUS
   * bounds, which framed the pre-tidy wall. Reading a ref makes the fit always
   * use the committed geometry.
   */
  const boundsRef = useRef(wallBounds)
  boundsRef.current = wallBounds

  const hasNotes = visible.length > 0



  /** Write the camera onto the two nodes that own it. No React, no layout. */
  const applyCamera = useCallback((): void => {
    const current = camera.current
    const world = worldRef.current
    const viewport = viewportRefCurrent.current
    if (world !== null) world.style.transform = `translate3d(${current.panX}px, ${current.panY}px, 0) scale(${current.zoom})`
    // The centrepiece is a HUD, not a card: it is pinned to the viewport's middle
    // and keeps its NATURAL size at every zoom.
    //
    // It used to be counter-scaled by `min(1, zoom)` so that its world footprint
    // stayed constant and the clear rectangle could be a fixed invariant. The cost
    // was that zooming out to frame a large wall shrank the greeting and the
    // capture field with it — at the 42% fit floor the input was 42% of its size,
    // which read as a broken control rather than a zoomed view. A fixed screen
    // size is the right contract for page chrome; the reserve follows the painted
    // box instead (`centreReserve`), so the middle still stays clear where it
    // matters.
    const centre = centreRef.current
    if (centre !== null) centre.style.transform = 'translate(-50%, -50%)'
    if (viewport !== null) {
      // The paper's dots belong to the world, so their pitch and offset follow
      // the camera instead of staying a fixed screen texture under the cards.
      viewport.style.backgroundSize = `${DOT_PITCH * current.zoom}px ${DOT_PITCH * current.zoom}px`
      viewport.style.backgroundPosition = `${current.panX}px ${current.panY}px`
    }
  }, [])

  /** A pending animated camera move, cancelled by any direct camera write. */
  const tween = useRef<number>(0)
  const stopTween = useCallback((): void => {
    if (tween.current !== 0) {
      cancelAnimationFrame(tween.current)
      tween.current = 0
    }
  }, [])

  /**
   * Animate the camera to an exact zoom and pan, so the wall glides instead of
   * jumping.
   *
   * A hard cut when a new card arrives outside the viewport is disorienting: the
   * user cannot tell whether the wall moved or a different wall appeared. A short
   * ease makes the relationship between "where I was" and "where the card is"
   * legible, which is the whole point of revealing it.
   *
   * This takes the PAN rather than a world point because the reveal has to aim at
   * a screen position that is deliberately NOT the middle of the viewport: the
   * centrepiece occupies that middle, so a card "centred" there is a card hidden
   * behind the field.
   */
  const glideCameraTo = useCallback((zoomTarget: number, panX: number, panY: number): void => {
    const target = clampZoom(zoomTarget)
    const to = { zoom: target, panX, panY }
    stopTween()
    const from = { ...camera.current }
    if (typeof requestAnimationFrame !== 'function') {
      camera.current = { ...to }
      setZoom(to.zoom)
      applyCamera()
      return
    }
    const started = performance.now()
    const frame = (now: number): void => {
      const progress = Math.min(1, (now - started) / REVEAL_MS)
      // Ease-out cubic: fast at first so the move feels responsive, settled at
      // the end so the card does not arrive still sliding.
      const eased = 1 - (1 - progress) ** 3
      camera.current = {
        zoom: from.zoom + (to.zoom - from.zoom) * eased,
        panX: from.panX + (to.panX - from.panX) * eased,
        panY: from.panY + (to.panY - from.panY) * eased,
      }
      applyCamera()
      if (progress < 1) {
        tween.current = requestAnimationFrame(frame)
        return
      }
      tween.current = 0
      camera.current = { ...to }
      setZoom(to.zoom)
      applyCamera()
    }
    tween.current = requestAnimationFrame(frame)
    // The zoom readout updates once at the end: per-frame setState would re-render
    // the whole wall during the animation.
    setZoom(to.zoom)
  }, [applyCamera, stopTween])

  /**
   * Put one world point in the middle of the visible area, at the current zoom.
   *
   * This is for FRAMING a wall (first open, reset, tidy), never for revealing a
   * single card: the middle of the viewport is where the centrepiece is drawn.
   */
  const glideTo = useCallback((zoomTarget: number, worldX: number, worldY: number): void => {
    const viewport = viewportRefCurrent.current
    if (viewport === null) return
    const target = clampZoom(zoomTarget)
    glideCameraTo(target, viewport.clientWidth / 2 - worldX * target, viewport.clientHeight / 2 - worldY * target)
  }, [glideCameraTo])

  /** Put one world point in the middle of the visible area, at the current zoom. */
  const centreOn = useCallback((worldX: number, worldY: number): void => {
    stopTween()
    const viewport = viewportRefCurrent.current
    const current = camera.current
    if (viewport !== null) {
      // "Middle" is the middle of the VISIBLE area, not of the viewport: the dock
      // floats over the bottom of the canvas, so centring on the raw viewport
      // pushes the wall's bottom row under it.
      const dock = dockRef.current
      const bottomInset = dock === null ? 0 : dock.offsetHeight + 24
      current.panX = viewport.clientWidth / 2 - worldX * current.zoom
      current.panY = (viewport.clientHeight - bottomInset) / 2 - worldY * current.zoom
    }
    applyCamera()
  }, [applyCamera, stopTween])

  /** Zoom, keeping the world point under `anchor` fixed. */
  const zoomTo = useCallback((next: number, anchor?: { x: number; y: number }): void => {
    const viewport = viewportRefCurrent.current
    const current = camera.current
    const target = clampZoom(next)
    if (viewport === null) {
      current.zoom = target
      setZoom(target)
      return
    }
    const ax = anchor?.x ?? viewport.clientWidth / 2
    const ay = anchor?.y ?? viewport.clientHeight / 2
    // The world point under the anchor must not move.
    const worldX = (ax - current.panX) / current.zoom
    const worldY = (ay - current.panY) / current.zoom
    current.zoom = target
    current.panX = ax - worldX * target
    current.panY = ay - worldY * target
    setZoom(target)
    applyCamera()
  }, [applyCamera])

  /**
   * Frame the whole wall: pick the zoom that fits it, then centre it.
   *
   * A wall that overflows the viewport at 100% shows a middle but not a wall, and
   * a wall of three cards at 40% is unreadable. So the fit zoom is capped at 1
   * (never magnify a small wall) and floored at the readable minimum; the
   * resulting camera is what "reset view" and the first open use.
   */
  const fitWall = useCallback((): void => {
    const viewport = viewportRefCurrent.current
    if (viewport === null) return
    // A zero-sized viewport has no framing to compute (jsdom, a hidden panel), but
    // the camera must still be written: the transform is the only thing that says
    // where the wall is, and leaving it unset would silently skip the centre.
    const availableWidth = viewport.clientWidth || 960
    const availableHeight = viewport.clientHeight || 640

    // Prefer the rendered geometry, fall back to the computed bounds.
    //
    // `offsetLeft`/`offsetWidth` are the card's untransformed layout box, so they
    // are the truth about what occupies space. They are zero in a DOM without
    // layout (jsdom, a hidden panel), which is why the computed bounds remain the
    // fallback rather than being replaced.
    const world = worldRef.current
    let minX = Number.POSITIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    if (world !== null) {
      for (const node of world.querySelectorAll<HTMLElement>('.skw-note')) {
        const x = node.offsetLeft
        const y = node.offsetTop
        const width = node.offsetWidth
        const height = node.offsetHeight
        if (width === 0 || height === 0) continue
        minX = Math.min(minX, x)
        minY = Math.min(minY, y)
        maxX = Math.max(maxX, x + width)
        maxY = Math.max(maxY, y + height)
      }
    }
    const measured = Number.isFinite(minX) && Number.isFinite(minY) && maxX > minX
    const bounds = boundsRef.current
    const boxWidth = measured ? maxX - minX : bounds.width
    const boxHeight = measured ? maxY - minY : bounds.height
    const centreX = measured ? (minX + maxX) / 2 : bounds.centre.x
    const centreY = measured ? (minY + maxY) / 2 : bounds.centre.y

    // A margin so the outermost cards do not touch the viewport edge, and a
    // floor so framing never shrinks the wall into unreadable confetti: below
    // this the user is better off seeing part of the wall at a legible size and
    // panning for the rest.
    //
    // The floor is 42%, not 50%. It was chosen when the packer laid cards out in
    // rings, whose first radius is the reserve's half-diagonal, so a 14-card wall
    // needed ~2300x2000 of world and a 50% floor left its outer cards outside the
    // viewport. The contour packer is roughly twice as tight (a 14-card wall now
    // needs ~1290x670), so the floor is now a backstop rather than the normal
    // case — kept because a genuinely huge wall must still stay legible rather
    // than be shrunk into confetti.
    //
    // The bottom inset is the dock's own height: it floats OVER the canvas, so
    // framing against the raw viewport put the wall's bottom row behind it. The
    // number is measured rather than assumed, because the dock's height changes
    // with the locale's label lengths.
    const margin = 48
    const dock = dockRef.current
    const bottomInset = dock === null ? 0 : dock.offsetHeight + 24
    const usableHeight = Math.max(120, availableHeight - margin - bottomInset)
    const fit = Math.min(
      (availableWidth - margin * 2) / Math.max(1, boxWidth),
      usableHeight / Math.max(1, boxHeight),
    )
    const FIT_FLOOR = 0.42
    const target = clampZoom(Math.min(1, Math.max(FIT_FLOOR, fit)))
    camera.current.zoom = target
    setZoom(target)
    centreOn(centreX, centreY)
  }, [centreOn])

  /** Put the wall back in view at the zoom that frames it. */
  const resetView = useCallback((): void => {
    // `fitWall` computes AND applies the zoom; setting zoom=1 first would leave
    // the readout and the transform disagreeing whenever the wall needs <100%.
    fitWall()
  }, [fitWall])

  /**
   * The clear rectangle the wall must leave for its centrepiece, in WORLD pixels.
   *
   * Two things live here and they are decided differently on purpose.
   *
   * The SIZE is the documented constant, independent of the camera. The
   * centrepiece is a HUD that keeps its natural screen size at every zoom
   * (`applyCamera` writes only the centring transform), so its world footprint
   * grows as the camera zooms out — but deriving this reserve from the LIVE zoom
   * is the wrong fix, because placements are PERSISTED. A reserve that shrank and
   * grew with the camera would make a card packed clear at 100% an offender at
   * 50%, and re-deriving it per frame from the zoom would let the reserve, the
   * wall's size and the framing zoom chase each other. That feedback loop is why
   * the size is a constant.
   *
   * The CONSTANT is nevertheless sized for the framing floor rather than for
   * 100%, and that distinction was a real defect: with a zoom-1-sized reserve the
   * painted field needed more world clearance than the reserve granted at any
   * zoom below ~77%, so a tidied card could graze the field's edge. See
   * `CENTRE_RESERVE` for the derivation. Content can still pass under the HUD at
   * a deep zoom-out, which is expected for page chrome over a canvas — what must
   * never happen is a card being created where the user cannot see it, and that
   * is `revealBox`'s job: it measures the PAINTED box in screen space, so it is
   * exact at whatever zoom is on screen right now.
   *
   * The POSITION is the camera's business. The centrepiece is pinned to the
   * middle of the viewport, so as the paper pans the patch of world it covers
   * travels with it. Reporting only half-extents made the Host keep the world
   * ORIGIN clear while the field sat somewhere else entirely: a capture on a
   * panned wall was placed — and then revealed — directly behind the field.
   * Converting the field's painted centre back through the camera gives the world
   * point it really sits over.
   */
  const centreReserve = useCallback((): CentreReserve => {
    const base = CENTRE_RESERVE
    const viewport = viewportRefCurrent.current
    const centre = centreRef.current
    if (viewport === null || centre === null) return base
    const view = viewport.getBoundingClientRect()
    const block = centre.getBoundingClientRect()
    if (view.width === 0 || view.height === 0 || block.width === 0 || block.height === 0) return base
    const zoomNow = camera.current.zoom
    const screenX = block.left + block.width / 2 - view.left
    const screenY = block.top + block.height / 2 - view.top
    return {
      x: (screenX - camera.current.panX) / zoomNow,
      y: (screenY - camera.current.panY) / zoomNow,
      halfWidth: base.halfWidth,
      halfHeight: base.halfHeight,
    }
  }, [])

  /**
   * Bring one world box into view, without parking it behind the centrepiece.
   *
   * Creating a card must never be a guess: if the nearest free gap is off screen,
   * the wall glides so the card is visible. But "visible" cannot mean "centred on
   * the viewport", because the centrepiece is a screen-space overlay pinned to
   * that exact middle — centring the new card put it directly BEHIND the capture
   * field it was just typed into. That was the reported defect, and it reproduced
   * at 41% of the card's own area on the default camera.
   *
   * So the card is placed in the free space AROUND the field instead: one of four
   * positions hugging the field's projected rectangle (above, below, left, right),
   * choosing the one that needs the least camera movement and still fits on
   * screen. A card that is already visible and clear of the field moves nothing,
   * because stealing the view from someone who is reading is worse than the card
   * being slightly off-centre.
   */
  const revealBox = useCallback((box: { x: number; y: number; width: number; height: number }): void => {
    const viewport = viewportRefCurrent.current
    if (viewport === null) return
    const width = viewport.clientWidth || 960
    const height = viewport.clientHeight || 640
    const margin = 72
    // The dock floats over the bottom of the canvas, so the usable area stops
    // above it: revealing a card underneath the dock fails the same way as
    // revealing it underneath the field.
    const dock = dockRef.current
    const bottomInset = dock === null ? 0 : dock.offsetHeight + 24
    const usableBottom = height - margin - bottomInset

    // Where the centrepiece is DRAWN, in canvas coordinates.
    //
    // The overlay is pinned to the viewport middle, so its screen position does
    // not depend on the camera pan at all — which is exactly why centring a card
    // on the viewport middle hid it behind the field, and why the fix has to work
    // in screen space rather than in world space.
    const view = viewport.getBoundingClientRect()
    const centre = centreRef.current
    const blockRect = centre === null ? null : centre.getBoundingClientRect()
    const fieldX = blockRect === null ? width / 2 : blockRect.left + blockRect.width / 2 - view.left
    const fieldY = blockRect === null ? height / 2 : blockRect.top + blockRect.height / 2 - view.top

    /**
     * The field's SCREEN half-extents.
     *
     * The painted box is the truth: the centrepiece is a HUD with a fixed screen
     * size, so what it covers on screen does not depend on the zoom at all. When
     * there is no layout to measure (jsdom, a hidden panel, the first frame) the
     * documented reserve is converted to screen space instead — world pixels times
     * the camera scale — so the fallback still describes the same rectangle.
     */
    const measured = blockRect !== null && blockRect.width > 0 && blockRect.height > 0
    const halfW = measured ? blockRect.width / 2 : CENTRE_RESERVE.halfWidth * camera.current.zoom
    const halfH = measured ? blockRect.height / 2 : CENTRE_RESERVE.halfHeight * camera.current.zoom

    const cardX = box.x + box.width / 2
    const cardY = box.y + box.height / 2
    const screenX = cardX * camera.current.zoom + camera.current.panX
    const screenY = cardY * camera.current.zoom + camera.current.panY

    /** Whether the card, centred at a screen point, is fully inside the usable area. */
    const fitsAt = (x: number, y: number, zoom: number): boolean =>
      x - (box.width * zoom) / 2 >= margin &&
      x + (box.width * zoom) / 2 <= width - margin &&
      y - (box.height * zoom) / 2 >= margin &&
      y + (box.height * zoom) / 2 <= usableBottom

    /** Whether the card, centred at a screen point, would be drawn behind the field. */
    const hiddenAt = (x: number, y: number, zoom: number): boolean =>
      x - (box.width * zoom) / 2 < fieldX + halfW &&
      x + (box.width * zoom) / 2 > fieldX - halfW &&
      y - (box.height * zoom) / 2 < fieldY + halfH &&
      y + (box.height * zoom) / 2 > fieldY - halfH

    // Already visible and clear of the field: move nothing. Stealing the view
    // from someone who is reading is worse than the card being off-centre.
    if (fitsAt(screenX, screenY, camera.current.zoom) && !hiddenAt(screenX, screenY, camera.current.zoom)) return

    /**
     * The best place to show the card, trying the current zoom first and then
     * progressively smaller ones.
     *
     * The four candidates hug the field's rectangle — above, below, left, right —
     * so a revealed card is always NEXT TO the field rather than behind it. When
     * none of them fits at the current zoom the card is simply too big for the
     * gap beside the field, and zooming out is the honest answer: it enlarges the
     * usable area without ever moving the field.
     */
    const gap = 26
    for (let step = 0; step <= 8; step += 1) {
      const zoom = step === 0
        ? camera.current.zoom
        : Math.max(ZOOM_MIN, camera.current.zoom * 0.88 ** step)
      const halfCardW = (box.width * zoom) / 2
      const halfCardH = (box.height * zoom) / 2
      const candidates = [
        { x: fieldX, y: fieldY - halfH - gap - halfCardH },
        { x: fieldX, y: fieldY + halfH + gap + halfCardH },
        { x: fieldX - halfW - gap - halfCardW, y: fieldY },
        { x: fieldX + halfW + gap + halfCardW, y: fieldY },
      ]
      let best: { x: number; y: number; zoom: number; cost: number } | null = null
      for (const candidate of candidates) {
        if (!fitsAt(candidate.x, candidate.y, zoom)) continue
        if (hiddenAt(candidate.x, candidate.y, zoom)) continue
        const cost = Math.hypot(candidate.x - screenX, candidate.y - screenY)
        if (best === null || cost < best.cost) best = { x: candidate.x, y: candidate.y, zoom, cost }
      }
      if (best !== null) {
        // Convert the chosen SCREEN position back into a camera pan, and glide.
        glideCameraTo(best.zoom, best.x - cardX * best.zoom, best.y - cardY * best.zoom)
        return
      }
      if (zoom <= ZOOM_MIN) break
    }

    // A card bigger than the whole usable area: frame it on the side with the
    // most room instead of leaving it off screen entirely.
    const targetZoom = Math.max(ZOOM_MIN, Math.min(
      camera.current.zoom,
      (width - margin * 2) / Math.max(1, box.width),
      (usableBottom - margin) / Math.max(1, box.height),
    ))
    const y = fieldY + halfH + gap + (box.height * targetZoom) / 2
    glideCameraTo(targetZoom, width / 2 - cardX * targetZoom, y - cardY * targetZoom)
  }, [glideCameraTo])

  /** The card that just arrived, so it can be highlighted and revealed once. */
  const arrival = useRef<{ id: string; token: number } | null>(null)

  /**
   * React to a freshly created note: highlight it, then make sure it is visible.
   *
   * This is the second half of "creating a note must not be a leap of faith". The
   * Host places the card in the nearest free gap; this effect then finds the card
   * in the committed list, marks it for the arrival animation and, if the gap is
   * outside the current viewport, moves the camera to it.
   */
  useEffect(() => {
    const pending = arrival.current
    if (pending === null) return
    const note = notes.find((candidate) => candidate.id === pending.id)
    if (note === undefined) return
    arrival.current = null
    const layout = layoutOf(note, stableIndex.get(note.id) ?? 0)
    // One frame so the card's DOM box exists at its final placement; measuring it
    // synchronously here would read the pre-placement geometry.
    const frame = requestAnimationFrame(() => {
      if (!alive.current) return
      revealBox(footprintOf(note, layout))
    })
    const timer = setTimeout(() => {
      if (alive.current) setArrivedId((current) => (current === pending.id ? null : current))
    }, ARRIVAL_MS)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
    // `notes` is the trigger: the card exists only after the reconcile commits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes])

  /**
   * Wheel: pan by default, zoom with ⌘/Ctrl (which is also how a trackpad pinch
   * arrives). Bound through a callback ref, not an effect: an effect keyed on
   * render state can run before the canvas exists (the wall is still loading) or
   * keep a listener on a node React has since replaced, and both failures are
   * silent — the wheel simply does nothing. A callback ref attaches exactly when
   * the node is created and detaches exactly when it goes away.
   *
   * It is also registered natively rather than through React so the listener can
   * be non-passive and actually suppress the browser's own page zoom.
   */
  const onWheel = useCallback((event: WheelEvent): void => {
    const node = viewportRefCurrent.current
    if (node === null) return
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault()
      const rect = node.getBoundingClientRect()
      zoomTo(camera.current.zoom - event.deltaY * 0.0022, { x: event.clientX - rect.left, y: event.clientY - rect.top })
      return
    }
    // A plain wheel pans the wall. `preventDefault` stops the surrounding page
    // from scrolling behind the canvas, which made the wall feel detached.
    event.preventDefault()
    camera.current.panX -= event.deltaX * WHEEL_PAN
    camera.current.panY -= event.deltaY * WHEEL_PAN
    applyCamera()
  }, [applyCamera, zoomTo])

  /** Attach the wheel listener to the canvas node, and only to that node. */
  const bindViewport = useCallback((node: HTMLDivElement | null): void => {
    viewportRefCurrent.current = node
    detachWheel.current?.()
    detachWheel.current = null
    if (node === null) return
    node.addEventListener('wheel', onWheel, { passive: false })
    detachWheel.current = () => node.removeEventListener('wheel', onWheel)
  }, [onWheel])

  // A new handler identity must be re-bound to the node that is already mounted.
  useEffect(() => {
    const node = viewportRefCurrent.current
    if (node === null) return
    detachWheel.current?.()
    node.addEventListener('wheel', onWheel, { passive: false })
    detachWheel.current = () => node.removeEventListener('wheel', onWheel)
  }, [onWheel])

  // A viewport resize (window drag, sidebar collapse) must not leave the wall
  // half off screen: re-fit it, but only when it is not being interacted with.
  useEffect(() => {
    const node = viewportRefCurrent.current
    if (node === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (drag.current !== null || pan.current !== null) return
      centreRequest.current = true
      setViewportTick((value) => value + 1)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [view])

  /**
   * Re-apply the camera after every render.
   *
   * Cheap (two style writes) and always correct: the pointer loop mutates
   * `camera.current` directly, so a render triggered by anything else must not
   * leave the nodes showing a stale transform.
   */
  useLayoutEffect(() => {
    if (view !== 'canvas') {
      // Returning to the canvas refits it, matching the old passive-effect tick
      // without letting a post-paint reset race a user's first zoom click.
      centreRequest.current = true
      return
    }
    // The loading commit has no canvas node yet; keep the initial centre request
    // pending until the canvas commits in the same layout pass as its refs.
    if (viewportRefCurrent.current === null) return
    if (centreRequest.current) {
      centreRequest.current = false
      fitWall()
      return
    }
    applyCamera()
  }, [applyCamera, fitWall, view, viewportTick, hasNotes])

  /**
   * Begin dragging a relation out of a card.
   *
   * The pointer loop itself lives in the one window listener below; this only
   * captures the source geometry and marks the canvas as "linking" (crosshair).
   * Nothing here calls setState: the rubber band is an imperatively written SVG
   * path, because re-rendering the wall on every pointermove is exactly what the
   * canvas is built to avoid.
   */
  function startLinkDrag(note: Note, event: React.PointerEvent<HTMLElement>): void {
    if (event.button !== 0 || event.isPrimary === false || linkDrag.current !== null) return
    const box = cardBoxes.get(note.id)
    if (box === undefined) return
    // Do NOT preventDefault on pointerdown: it suppresses the compatibility
    // click, and the handle's click is how the picker opens. The card and the
    // canvas already set user-select: none / touch-action: none, so there is no
    // selection to suppress here.
    const node = event.currentTarget as HTMLElement
    linkDrag.current = {
      pointerId: event.pointerId,
      fromId: note.id,
      fromBox: box,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
      targetId: null,
      frame: 0,
      node,
    }
    viewportRefCurrent.current?.setAttribute('data-linking', 'true')
    try {
      node.setPointerCapture?.(event.pointerId)
    } catch {
      // The window-level listeners still receive the gesture.
    }
  }

  /** Open the picker fallback, unless this click is the tail of a drag. */
  function openLinkPicker(note: Note): void {
    if (ignoreHandleClick.current) return
    setLinkPicker(note)
  }

  /** Begin a drag; the move itself is applied on pointerup through the Host. */
  function startDrag(note: Note, event: React.PointerEvent<HTMLElement>): void {
    if (event.button !== 0 || event.isPrimary === false) return
    // Shift turns the card itself into the relation handle: the shortcut for
    // people who do not want to find the small dot. Link mode does the same for
    // every press, because in that mode the whole card is the connector.
    if (event.shiftKey || linkModeRef.current) {
      startLinkDrag(note, event)
      return
    }
    const layout = layoutOf(note, indexOf(note))
    const node = event.currentTarget as HTMLElement
    // Mark the card as dragging directly on the node: going through React state
    // here re-rendered the entire wall on press and release, which is the main
    // reason the drag felt laggy. The CSS hook is a data attribute, so it costs
    // one attribute write instead — and it disables the placement transition,
    // which is what keeps the card glued to the pointer.
    node.setAttribute('data-dragging', 'true')
    // The card moves by transform during the gesture, so the curve geometry is
    // stale until the drop writes a new layout. Fading the whole layer is the
    // documented cheap behaviour: a snapping line is worse than no line.
    worldRef.current?.setAttribute('data-links-faded', 'true')
    // Assign through a named value, not an inline literal: a literal followed
    // by a `(` on the next line parses as a call expression, not as ASI.
    drag.current = {
      id: note.id,
      note,
      pointerId: event.pointerId,
      node,
      startX: event.clientX,
      startY: event.clientY,
      originX: layout.x,
      originY: layout.y,
      rotate: layout.rotate,
      width: layout.width,
      moved: false,
      captured: false,
      frame: 0,
      lastX: event.clientX,
      lastY: event.clientY,
    }
    // Capture is an optimisation, not a requirement: the move/up listeners are
    // on `window`, so the drag works without it. Guarded because a capture call
    // throws when the pointer id is no longer active (and in DOM-less tests).
    try {
      node.setPointerCapture?.(event.pointerId)
      drag.current.captured = true
    } catch {
      // Ignore: the window-level listeners still receive the drag.
    }
  }

  /** Begin a canvas pan when the press lands on empty paper, not on a card. */
  function startPan(event: React.PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0 || event.isPrimary === false) return
    const target = event.target as HTMLElement | null
    if (target !== null && target.closest('.skw-note') !== null) return
    const node = viewportRefCurrent.current
    if (node === null) return
    node.setAttribute('data-panning', 'true')
    pan.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: camera.current.panX,
      originY: camera.current.panY,
      node,
      frame: 0,
      lastX: event.clientX,
      lastY: event.clientY,
    }
  }

  /**
   * The pointer loop.
   *
   * Registered ONCE for the page's lifetime, not per drag: an effect keyed on
   * `draggingId` tore down and re-added three window listeners on every press
   * and release, and re-registered whenever `notes` changed mid-drag. Every
   * handler below reads live state from refs, so a single registration is
   * correct for any number of drags and pans.
   *
   * Three things keep the drag smooth:
   * - the offset is written on one element's `transform`, and the placement
   *   transition is disabled while dragging (an animated transform fights every
   *   frame of input and reads as rubber-banding);
   * - several pointermoves are coalesced into one write per animation frame,
   *   because a high-rate trackpad emits far more events than there are paints;
   * - nothing in this path calls setState, so React never re-renders the wall
   *   while the pointer is down.
   */
  useEffect(() => {
    /** The world point under a client-space pointer, through the live camera. */
    const worldPointFromClient = (clientX: number, clientY: number): Point => {
      const viewport = viewportRefCurrent.current
      if (viewport === null) return { x: 0, y: 0 }
      const rect = viewport.getBoundingClientRect()
      return {
        x: (clientX - rect.left - camera.current.panX) / camera.current.zoom,
        y: (clientY - rect.top - camera.current.panY) / camera.current.zoom,
      }
    }

    /** Drop the target card's highlight, wherever it currently is. */
    const clearLinkTarget = (): void => {
      document.querySelector('.skw-note[data-link-target="true"]')?.removeAttribute('data-link-target')
    }

    /** Hide the dashed rubber band; the next gesture will size it again. */
    const hidePendingLink = (): void => {
      const svg = pendingSvgRef.current
      if (svg !== null) svg.style.display = 'none'
    }

    /** Compact SVG number; the preview does not need sub-pixel precision. */
    const num = (value: number): string => (Math.round(value * 100) / 100).toString()

    /**
     * Paint the in-flight relation.
     *
     * Runs at most once per animation frame and writes only the pending path and
     * one card's `data-link-target` attribute — no React state. If the pointer is
     * over another card, the preview snaps to that card's border and uses the
     * same curve the final edge will get; otherwise it follows the cursor with a
     * gentler bend.
     */
    const paintLinkDrag = (current: NonNullable<typeof linkDrag.current>): void => {
      current.frame = 0
      if (!current.moved) return
      const world = worldPointFromClient(current.lastX, current.lastY)
      const element = typeof document.elementFromPoint === 'function'
        ? document.elementFromPoint(current.lastX, current.lastY)
        : null
      const card = element instanceof Element ? element.closest('.skw-note') as HTMLElement | null : null
      const candidate = card?.getAttribute('data-note-id') ?? null
      const targetId = candidate !== null && candidate !== current.fromId && cardBoxesRef.current.has(candidate)
        ? candidate
        : null
      if (targetId !== current.targetId) {
        clearLinkTarget()
        current.targetId = targetId
        if (targetId !== null) {
          document.querySelector(`.skw-note[data-note-id="${targetId}"]`)?.setAttribute('data-link-target', 'true')
        }
      }

      const svg = pendingSvgRef.current
      const path = pendingPathRef.current
      if (svg === null || path === null) return
      const targetBox = targetId === null ? null : cardBoxesRef.current.get(targetId)
      let geometry
      if (targetBox === undefined || targetBox === null) {
        const start = boundaryPoint(current.fromBox, world.x, world.y, 6)
        const dx = world.x - start.x
        const dy = world.y - start.y
        const distance = Math.hypot(dx, dy) || 1
        const bend = curvatureOf(`pending:${current.fromId}`, distance)
        const control = {
          x: (start.x + world.x) / 2 - (dy / distance) * bend,
          y: (start.y + world.y) / 2 + (dx / distance) * bend,
        }
        const mid = {
          x: 0.25 * start.x + 0.5 * control.x + 0.25 * world.x,
          y: 0.25 * start.y + 0.5 * control.y + 0.25 * world.y,
        }
        geometry = {
          key: `pending:${current.fromId}`,
          start,
          end: world,
          control,
          mid,
          d: `M ${num(start.x)} ${num(start.y)} Q ${num(control.x)} ${num(control.y)} ${num(world.x)} ${num(world.y)}`,
        }
      } else {
        geometry = linkGeometry(current.fromBox, targetBox, edgeKey(current.fromId, targetId!))
      }
      const bounds = linkBounds([geometry], 16)
      if (bounds === null) return
      // The pending path is written by hand, so its screen-constant width and
      // dash pattern have to be applied here rather than by React props.
      const zoomNow = Math.max(0.1, camera.current.zoom)
      path.setAttribute('stroke-width', (1.6 / zoomNow).toString())
      path.setAttribute('stroke-dasharray', `${(4 / zoomNow).toString()} ${(3 / zoomNow).toString()}`)
      path.setAttribute('d', geometry.d)
      svg.setAttribute('viewBox', `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`)
      svg.style.left = `${bounds.x}px`
      svg.style.top = `${bounds.y}px`
      svg.style.width = `${bounds.width}px`
      svg.style.height = `${bounds.height}px`
      svg.style.display = 'block'
    }

    /** End or cancel a relation drag without creating anything. */
    const endLinkDrag = (current: NonNullable<typeof linkDrag.current>): void => {
      if (current.frame !== 0) {
        cancelAnimationFrame(current.frame)
        current.frame = 0
      }
      clearLinkTarget()
      hidePendingLink()
      viewportRefCurrent.current?.removeAttribute('data-linking')
      if (current.node !== null) {
        try {
          current.node.releasePointerCapture?.(current.pointerId)
        } catch {
          // The pointer may already be gone.
        }
      }
    }

    const paintDrag = (current: NonNullable<typeof drag.current>): void => {
      current.frame = 0
      const node = current.node
      if (node === null) return
      // The world wrapper is scaled, so a translate inside it is multiplied by
      // the zoom: dividing keeps the card exactly under the pointer.
      const zoomNow = camera.current.zoom
      const dx = (current.lastX - current.startX) / zoomNow
      const dy = (current.lastY - current.startY) / zoomNow
      node.style.transform = `translate3d(${dx}px, ${dy}px, 0) rotate(${current.rotate}deg)`
    }

    const paintPan = (current: NonNullable<typeof pan.current>): void => {
      current.frame = 0
      camera.current.panX = current.originX + (current.lastX - current.startX)
      camera.current.panY = current.originY + (current.lastY - current.startY)
      applyCamera()
    }

    const move = (event: PointerEvent): void => {
      const linking = linkDrag.current
      if (linking !== null && event.pointerId === linking.pointerId) {
        linking.lastX = event.clientX
        linking.lastY = event.clientY
        if (!linking.moved) {
          if (Math.hypot(event.clientX - linking.startX, event.clientY - linking.startY) < LINK_DRAG_THRESHOLD) return
          linking.moved = true
        }
        if (linking.frame === 0) linking.frame = requestAnimationFrame(() => paintLinkDrag(linking))
        return
      }
      const current = drag.current
      if (current !== null && event.pointerId === current.pointerId) {
        current.lastX = event.clientX
        current.lastY = event.clientY
        if (!current.moved) {
          if (Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < DRAG_THRESHOLD) return
          current.moved = true
        }
        // Coalesce: one transform write per frame instead of one per event.
        if (current.frame === 0) current.frame = requestAnimationFrame(() => paintDrag(current))
        return
      }
      const panning = pan.current
      if (panning !== null && event.pointerId === panning.pointerId) {
        panning.lastX = event.clientX
        panning.lastY = event.clientY
        if (panning.frame === 0) panning.frame = requestAnimationFrame(() => paintPan(panning))
      }
    }

    const finish = (event: PointerEvent): void => {
      const linking = linkDrag.current
      if (linking !== null && event.pointerId === linking.pointerId) {
        linkDrag.current = null
        linking.lastX = event.clientX
        linking.lastY = event.clientY
        // Cancel any queued frame first: if it ran after `hidePendingLink` it
        // would paint the rubber band back onto a finished gesture.
        if (linking.frame !== 0) {
          cancelAnimationFrame(linking.frame)
          linking.frame = 0
        }
        // Paint once more at the final pointer position so the drop target is
        // decided by where the pointer ACTUALLY ended, not the last rAF frame.
        paintLinkDrag(linking)
        const targetId = linking.targetId
        const moved = linking.moved
        const cancelled = event.type === 'pointercancel'
        endLinkDrag(linking)
        if (!moved || cancelled) return
        // The trailing click belongs to this drag, not to the handle's picker
        // and not to the card underneath (Shift+drag starts there).
        ignoreHandleClick.current = true
        ignoreCardClick.current = true
        ignoreCanvasClick.current = true
        setTimeout(() => {
          ignoreHandleClick.current = false
          ignoreCardClick.current = false
          ignoreCanvasClick.current = false
        }, 0)
        // A drag that ended over empty paper is a cancel, not a click.
        if (targetId === null) return
        const from = linking.fromId
        const key = edgeKey(from, targetId)
        // Optimistic edge: the reload below reconciles, but the curve appears
        // the moment the pointer is released instead of one round trip later.
        setLinks((previous) => previous.some((link) => edgeKey(link.from, link.to) === key)
          ? previous
          : [...previous, { from, to: targetId }])
        live.current.mutate(async () => { await api.link(from, targetId, undefined, life.current.signal) })
        return
      }
      const panning = pan.current
      if (panning !== null && event.pointerId === panning.pointerId) {
        pan.current = null
        // A pan is not a click: moving the paper must not clear the selection
        // the user just made. The flag is consumed by the canvas click and
        // cleared on the next task, after that click has had its chance.
        if (Math.hypot(panning.lastX - panning.startX, panning.lastY - panning.startY) >= DRAG_THRESHOLD) {
          ignoreCanvasClick.current = true
          setTimeout(() => { ignoreCanvasClick.current = false }, 0)
        }
        // A pan that ends inside the same frame never got painted: cancelling
        // the pending frame would silently drop the whole gesture, which is
        // exactly what a quick flick does. Apply the final offset instead.
        if (panning.frame !== 0) {
          cancelAnimationFrame(panning.frame)
          panning.frame = 0
          camera.current.panX = panning.originX + (panning.lastX - panning.startX)
          camera.current.panY = panning.originY + (panning.lastY - panning.startY)
          applyCamera()
        }
        panning.node?.removeAttribute('data-panning')
      }
      const current = drag.current
      if (current === null || event.pointerId !== current.pointerId) return
      drag.current = null
      if (current.frame !== 0) cancelAnimationFrame(current.frame)
      const node = current.node
      const zoomNow = camera.current.zoom
      const release = (): void => {
        if (current.captured) {
          try {
            node?.releasePointerCapture?.(event.pointerId)
          } catch {
            // The pointer may already be gone; nothing to release.
          }
        }
      }
      if (!current.moved) {
        // A press that never travelled is a click: drop the drag hook and let
        // the browser's click land on the card's own handlers.
        node?.removeAttribute('data-dragging')
        worldRef.current?.removeAttribute('data-links-faded')
        if (node !== null) node.style.transform = `rotate(${current.rotate}deg)`
        release()
        return
      }
      // A drag is not a click: the browser dispatches a click after the
      // pointerup, and selecting the card the user just moved would be both
      // surprising and visually noisy. Consume that one click.
      ignoreCardClick.current = true
      setTimeout(() => { ignoreCardClick.current = false }, 0)
      const dx = (current.lastX - current.startX) / zoomNow
      const dy = (current.lastY - current.startY) / zoomNow
      // The card keeps the tilt and width it had: a drag only changes where it
      // sits, so `rotate`/`width` come from the captured layout, not defaults.
      // Clamped with the same function the Host uses, so the card lands exactly
      // where it will be stored and never snaps after the reload.
      // A dropped card may not land on the centrepiece: the reserve is a magnetic
      // edge, not a rule that is only enforced when the wall is tidied.
      const layout = pushOutOfReserve(
        current.note,
        clampLayout({ x: current.originX + dx, y: current.originY + dy, rotate: current.rotate, width: current.width }),
        centreReserve(),
      )
      if (node !== null) {
        node.removeAttribute('data-dragging')
        // The optimistic layout below re-renders the card AND recomputes its
        // geometry in the same commit, so the layer can come back now.
        worldRef.current?.removeAttribute('data-links-faded')
        // Hand the drag offset over to `left`/`top` in the same frame: the new
        // world position is exactly where the card already is on screen, so the
        // React update below is invisible instead of a snap back to the corner
        // while the Host round-trip is still in flight.
        node.style.transform = `rotate(${current.rotate}deg)`
        node.style.left = `${layout.x}px`
        node.style.top = `${layout.y}px`
        release()
      }
      // Optimistic placement, reconciled by the reload that `mutate` runs.
      setNotes((previous) => previous.map((note) => (note.id === current.id ? { ...note, layout } : note)))
      live.current.mutate(async () => { await api.move(current.id, layout, life.current.signal) })
    }

    // Escape abandons a relation drag, matching the rest of the canvas; with no
    // drag in flight it leaves link mode. A sheet owns Escape while one is open.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      const linking = linkDrag.current
      if (linking !== null) {
        linkDrag.current = null
        endLinkDrag(linking)
        return
      }
      if (linkModeRef.current && document.querySelector('.skw-sheet') === null) setLinkMode(false)
    }
    window.addEventListener('keydown', onKeyDown)

    // `pointerup` and `pointercancel` share the same teardown; a cancel is not a
    // move, so `moved` decides whether a write happens.
    window.addEventListener('pointermove', move, { passive: true })
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      const pending = drag.current
      if (pending !== null && pending.frame !== 0) cancelAnimationFrame(pending.frame)
      const pendingPan = pan.current
      if (pendingPan !== null && pendingPan.frame !== 0) cancelAnimationFrame(pendingPan.frame)
      pan.current?.node?.removeAttribute('data-panning')
      const pendingLink = linkDrag.current
      if (pendingLink !== null) endLinkDrag(pendingLink)
    }
  }, [api, applyCamera])

  /** Stable action bag for the memoized cards. */
  const latestActions = useRef<CardActions | null>(null)
  latestActions.current = {
    edit: openComposer,
    patch: (note, patch) => { void mutate(async () => { await api.update(note.id, patch, life.current.signal) }) },
    remove: (note) => setConfirming(note),
    resize: (note, width) => {
      void mutate(async () => {
        const current = notes.find((candidate) => candidate.id === note.id)
        if (current !== undefined) await api.move(note.id, { ...layoutOf(current, stableIndex.get(current.id) ?? 0), width }, life.current.signal)
      })
    },
    drag: startDrag,
    select: (note) => {
      // A click that follows a moving drag is the browser's tail, not a
      // selection gesture.
      if (ignoreCardClick.current) return
      setSelection({ kind: 'note', id: note.id })
    },
    linkDrag: startLinkDrag,
    openLinkPicker,
  }
  const actions = useMemo<CardActions>(() => ({
    edit: (note) => latestActions.current?.edit(note),
    patch: (note, patch) => latestActions.current?.patch(note, patch),
    remove: (note) => latestActions.current?.remove(note),
    resize: (note, width) => latestActions.current?.resize(note, width),
    drag: (note, event) => latestActions.current?.drag(note, event),
    select: (note) => latestActions.current?.select(note),
    linkDrag: (note, event) => latestActions.current?.linkDrag(note, event),
    openLinkPicker: (note) => latestActions.current?.openLinkPicker(note),
  }), [])

  return (
    <section className="skw-page" aria-label={t('title')}>
      <style>{WALL_CSS}</style>
      <style>{EDITOR_CSS}</style>

      <div className="skw-body" data-view={view}>
        {error !== '' && (
          <p className="skw-error" role="alert">
            {error} <button className="skw-btn skw-btn-quiet" type="button" onClick={() => void reload({ includeArchived, sort })}>{t('retry')}</button>
          </p>
        )}
        {loading && notes.length === 0 ? (
          <div className="skw-empty"><p>{t('loading')}</p></div>
        ) : view === 'list' ? (
          <div className="skw-list">
            {visible.map((note) => (
              <NoteRow key={note.id} note={note} t={t} locale={activeLocale} linkCount={linkDegrees.get(note.id) ?? 0} onEdit={openComposer} />
            ))}
            {visible.length === 0 && <p className="skw-list-empty">{emptyCopy}</p>}
          </div>
        ) : view === 'grid' ? (
          <div className="skw-grid">
            {visible.map((note) => (
              <NoteCard key={note.id} note={note} index={indexOf(note)} surface="grid" t={t} locale={activeLocale}
                actions={actions} linkCount={linkDegrees.get(note.id) ?? 0} />
            ))}
            {visible.length === 0 && <p className="skw-list-empty">{emptyCopy}</p>}
          </div>
        ) : (
          <div
            ref={bindViewport}
            className="skw-canvas"
            data-zoomed={zoom !== 1}
            data-link-mode={linkMode ? 'true' : undefined}
            onPointerDown={startPan}
            onClick={(event) => {
              if (ignoreCanvasClick.current) return
              const target = event.target as HTMLElement | null
              // Cards, edges and the centrepiece own their own clicks. Only the
              // empty paper clears the selection.
              if (target !== null && target.closest('.skw-note, .skw-links, .skw-centre') !== null) return
              setSelection(null)
            }}
          >
            <div ref={worldRef} className="skw-world">
              {/*
                The rubber band for an in-flight relation. Always mounted, shown
                and sized imperatively by the pointer loop: putting its path in
                React state would re-render the wall on every pointermove.
              */}
              <svg ref={pendingSvgRef} className="skw-link-pending" aria-hidden="true">
                <path ref={pendingPathRef} className="skw-link-line" />
              </svg>
              <LinkLayer
                links={visibleLinks}
                boxes={cardBoxes}
                zoom={zoom}
                focusId={selectedNoteId}
                focusKey={focusKey}
                dimmed={relatedVisible}
                titles={noteTitles}
                onSelect={(key) => setSelection({ kind: 'link', key })}
              />
              {visible.map((note) => (
                <NoteCard key={note.id} note={note} index={indexOf(note)} surface="canvas" t={t} locale={activeLocale}
                  actions={actions} arrived={note.id === arrivedId} tone={toneOf(note.id)}
                  linkCount={linkDegrees.get(note.id) ?? 0} />
              ))}
            </div>

            {/*
              The wall's centrepiece.

              It is a SCREEN-space overlay, not part of the transformed world: the
              greeting and the capture field belong to the page, so they must stay
              put when the wall pans or zooms. `pointer-events: none` on the
              wrapper keeps the paper behind it draggable; only the field itself
              takes input. Tidy keeps a clear disc here (`CENTRE_RADIUS`), so a
              card is never hidden underneath.
            */}
            <div className="skw-centre" ref={centreRef} aria-hidden={false}>
              <p className="skw-centre-hello">{greeting}</p>
              <p className="skw-centre-tally" data-empty={visible.length === 0}>
                {/* An empty view still explains itself: the reason (no notes, no
                    matches, empty archive) is more useful here than a bare zero,
                    and the capture field stays available either way.

                    Otherwise the tally describes the WALL, not the current
                    filter: both numbers come from the Host's counts, so they
                    form a real breakdown ("14 notes · 8 archived"). Mixing a
                    filtered count with a wall-wide one produced nonsense like
                    "1 note · 8 archived" while searching, and taking the
                    archived number from the visible notes reported 0 on every
                    default wall, because that request excludes archived notes.
                    The dock's `count` label already reports the current view. */}
                {visible.length === 0
                  ? emptyCopy
                  : t('centreTally', { count: counts.live, archived: counts.archived })}
              </p>
              <form
                className="skw-capture"
                onSubmit={(event) => {
                  event.preventDefault()
                  const body = capture.trim()
                  if (body === '' || busy) return
                  void mutate(async () => {
                    // The reserve makes the Host place the card in a gap that is
                    // genuinely free on the CURRENT view, and the arrival marker
                    // then reveals and highlights it.
                    const note = await api.create({ body }, life.current.signal, { centreReserve: centreReserve() })
                    arrival.current = { id: note.id, token: Date.now() }
                    setArrivedId(note.id)
                    setCapture('')
                  })
                }}
              >
                <span className="skw-capture-icon" aria-hidden="true">✎</span>
                <input
                  className="skw-capture-input"
                  value={capture}
                  placeholder={t('capturePlaceholder')}
                  aria-label={t('capturePlaceholder')}
                  maxLength={LIMITS.body}
                  onChange={(event) => setCapture(event.target.value)}
                />
                <button className="skw-capture-go" type="submit" disabled={busy || capture.trim() === ''} aria-label={t('captureGo')}>
                  ↵
                </button>
              </form>
            </div>
            {linkMode && (
              <div className="skw-link-mode-hint" role="status" onPointerDown={(event) => event.stopPropagation()}>
                <span>{t('linkModeHint')}</span>
                <button type="button" onClick={() => setLinkMode(false)}>{t('linkModeExit')}</button>
              </div>
            )}
          </div>
        )}
      </div>

      {/*
        The floating dock.

        Everything that used to be a toolbar row across the top now lives at the
        bottom, over the canvas: the wall gets the whole window, and the controls
        sit where the pointer already is after a drag. It is one row of quiet
        pills, with the capture action on the right.
      */}
      {/*
        The floating dock.

        One quiet strip over the bottom of the canvas, so the wall gets the whole
        window and the controls sit where the pointer already is after a drag.
        It is deliberately SHORT: search, the filter that is actually in use, the
        view switch, zoom and the primary action. Everything that is a mode rather
        than a frequent click (sort order, the archive sweep) lives in one overflow
        menu, because nine always-visible controls in a row read as a toolbar and
        overflowed the page on a narrow window.
      */}
      <div className="skw-dock" ref={dockRef} role="toolbar" aria-label={t('title')}>
        <div className="skw-search-wrap">
          <span className="skw-search-icon" aria-hidden="true">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
              <circle cx="10.5" cy="10.5" r="6.2" stroke="currentColor" strokeWidth="1.8" />
              <path d="M15.4 15.4L20 20" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </span>
          <input className="skw-search" type="search" value={query} placeholder={t('search')} aria-label={t('search')}
            onChange={(event) => setQuery(event.target.value)} />
        </div>

        <span className="skw-dock-divider" aria-hidden="true" />

        <div className="skw-seg" role="group" aria-label={t('filters')}>
          {(['all', 'pinned', 'archived'] as const).map((key) => (
            <button key={key} type="button" data-on={filter === key} onClick={() => setFilter(key)}
              title={key === 'all' ? t('all') : key === 'pinned' ? t('pin') : t('archive')}>
              {key === 'all' ? t('all') : key === 'pinned' ? t('pin') : t('archive')}
            </button>
          ))}
        </div>

        <span className="skw-dock-divider" aria-hidden="true" />

        {/* Icons, not words: three words of view names made this the widest group
            in the dock, and the icons are unambiguous once the title explains them. */}
        <div className="skw-seg skw-seg-icons" role="group" aria-label={t('viewLabel')}>
          {(['canvas', 'grid', 'list'] as const).map((mode) => (
            <button key={mode} type="button" data-on={view === mode} onClick={() => setView(mode)}
              aria-label={t(`view_${mode}`)} title={t(`view_${mode}`)} aria-pressed={view === mode}>
              {mode === 'canvas' ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <rect x="3" y="4" width="8" height="7" rx="1.6" stroke="currentColor" strokeWidth="1.7" />
                  <rect x="13" y="7" width="8" height="6" rx="1.6" stroke="currentColor" strokeWidth="1.7" />
                  <rect x="6" y="14" width="8" height="6" rx="1.6" stroke="currentColor" strokeWidth="1.7" />
                </svg>
              ) : mode === 'grid' ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <rect x="3.5" y="3.5" width="7" height="7" rx="1.6" stroke="currentColor" strokeWidth="1.7" />
                  <rect x="13.5" y="3.5" width="7" height="7" rx="1.6" stroke="currentColor" strokeWidth="1.7" />
                  <rect x="3.5" y="13.5" width="7" height="7" rx="1.6" stroke="currentColor" strokeWidth="1.7" />
                  <rect x="13.5" y="13.5" width="7" height="7" rx="1.6" stroke="currentColor" strokeWidth="1.7" />
                </svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M4 6.5h16M4 12h16M4 17.5h11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              )}
            </button>
          ))}
        </div>

        {view === 'canvas' && (
          <>
            <span className="skw-dock-divider" aria-hidden="true" />
            <div className="skw-dock-zoom" role="group" aria-label={t('zoomLabel')}>
              <button className="skw-camera-btn" type="button" aria-label={t('zoomOut')} title={t('zoomOut')}
                onClick={() => zoomTo(camera.current.zoom - 0.15)}>−</button>
              <button className="skw-camera-value" type="button" aria-label={t('zoomReset')} title={t('zoomReset')}
                onClick={resetView}>{Math.round(zoom * 100)}%</button>
              <button className="skw-camera-btn" type="button" aria-label={t('zoomIn')} title={t('zoomIn')}
                onClick={() => zoomTo(camera.current.zoom + 0.15)}>+</button>
              <button className="skw-camera-btn" type="button" aria-label={t('arrange')} title={t('arrange')}
                disabled={busy || visible.length === 0} onClick={() => void tidyWall()}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9L12 3.5Z"
                    stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                  <path d="M18.5 16.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Z" fill="currentColor" />
                </svg>
              </button>
            </div>
            <span className="skw-dock-divider" aria-hidden="true" />
            <button className="skw-camera-btn skw-dock-link" type="button" data-on={linkMode}
              aria-label={t('linkMode')} title={t('linkMode')} aria-pressed={linkMode}
              onClick={() => setLinkMode((value) => !value)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="6.5" cy="12" r="2.8" stroke="currentColor" strokeWidth="1.7" />
                <circle cx="17.5" cy="12" r="2.8" stroke="currentColor" strokeWidth="1.7" />
                <path d="M9.3 12h5.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </button>
          </>
        )}

        {selectedLink !== null && (
          <>
            <span className="skw-dock-divider" aria-hidden="true" />
            <button
              className="skw-dock-disconnect"
              type="button"
              title={t('disconnect')}
              onClick={() => disconnectLink(selectedLink)}
            >
              {t('disconnect')}
            </button>
          </>
        )}

        <span className="skw-dock-divider" aria-hidden="true" />

        {/* Overflow: modes, not frequent clicks. */}
        <div className="skw-menu-wrap" ref={menuRef}>
          <button className="skw-camera-btn" type="button" data-on={menuOpen}
            aria-label={t('more')} title={t('more')} aria-expanded={menuOpen} aria-haspopup="menu"
            onClick={() => setMenuOpen((value) => !value)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="6" cy="12" r="1.6" fill="currentColor" />
              <circle cx="12" cy="12" r="1.6" fill="currentColor" />
              <circle cx="18" cy="12" r="1.6" fill="currentColor" />
            </svg>
          </button>
          {menuOpen && (
            <div className="skw-menu" role="menu" aria-label={t('more')}>
              <div className="skw-menu-label">{t('sortLabel')}</div>
              {(['pinned', 'created', 'updated'] as const).map((key) => (
                <button key={key} type="button" role="menuitemradio" aria-checked={sort === key} data-on={sort === key}
                  onClick={() => { setSort(key); setMenuOpen(false) }}>
                  <span className="skw-menu-tick" aria-hidden="true">{sort === key ? '✓' : ''}</span>
                  {key === 'pinned' ? t('sortPinned') : key === 'created' ? t('sortCreated') : t('sortUpdated')}
                </button>
              ))}
              {links.length > 0 && (
                <>
                  <div className="skw-menu-rule" role="separator" />
                  <button type="button" role="menuitem" disabled={busy}
                    onClick={() => { setMenuOpen(false); void tidyWall(true) }}>
                    <span className="skw-menu-tick" aria-hidden="true" />
                    {t('arrangeGrouped')}
                  </button>
                </>
              )}
              <div className="skw-menu-rule" role="separator" />
              <button type="button" role="menuitemcheckbox" aria-checked={showArchived} data-on={showArchived}
                onClick={() => setShowArchived((value) => !value)}>
                <span className="skw-menu-tick" aria-hidden="true">{showArchived ? '✓' : ''}</span>
                {showArchived ? t('hideArchived') : t('showArchived')}
              </button>
              {archivedCount > 0 && (
                <button type="button" role="menuitem" className="skw-menu-danger"
                  disabled={busy} onClick={() => { setMenuOpen(false); setConfirming('clear') }}>
                  <span className="skw-menu-tick" aria-hidden="true" />
                  {t('clearArchived')}
                </button>
              )}
            </div>
          )}
        </div>

        <span className="skw-count">{t('count', { count: visible.length })}</span>
        <button className="skw-dock-new" type="button" onClick={() => openComposer()} disabled={busy} aria-label={t('new')} title={t('new')}>
          +
        </button>
      </div>

      {draft && (
        <Composer key={draft.id ?? 'new'} draft={draft} t={t} locale={activeLocale} busy={busy} error={draftError} status={draftStatus}
          related={relatedForDraft}
          onAddRelated={addRelatedFromComposer}
          onRemoveRelated={removeRelatedFromComposer}
          onNavigateRelated={openRelatedNote}
          onChange={(patch) => setDraft((current) => (current === null ? current : { ...current, ...patch }))}
          onSave={() => void saveDraft()}
          onCancel={() => { if (!busy) { setDraft(null); setDraftError('') } }} />
      )}

      {linkPicker !== null && (
        <LinkPicker
          source={linkPicker}
          notes={visible.filter((note) => note.id !== linkPicker.id)}
          t={t}
          onPick={(target) => createLink(linkPicker, target)}
          onClose={() => setLinkPicker(null)}
        />
      )}

      {confirming !== null && (
        <ConfirmDialog
          title={confirming === 'clear' ? t('clearArchived') : t('delete')}
          message={confirming === 'clear' ? t('confirmClear') : t('confirmDelete')}
          confirmLabel={t('delete')}
          cancelLabel={t('cancel')}
          busy={busy}
          onConfirm={() => {
            const target = confirming
            setConfirming(null)
            void mutate(async () => {
              if (target === 'clear') await api.clearArchived(life.current.signal)
              else await api.remove([target.id], life.current.signal)
            })
          }}
          onCancel={() => setConfirming(null)}
        />
      )}
    </section>
  )
}

/** Translate one thrown value into display text the user can act on. */
function errorText(cause: unknown, t: Translate): string {
  if (cause instanceof ActionError) {
    const known: Record<string, string> = {
      'sticky-wall/empty-body': 'emptyBody',
      'sticky-wall/wall-full': 'wallFull',
      'sticky-wall/body-too-long': 'tooLong',
      'sticky-wall/title-too-long': 'tooLong',
    }
    const key = known[cause.code]
    return key === undefined ? cause.message : t(key)
  }
  return cause instanceof Error ? cause.message : String(cause)
}
