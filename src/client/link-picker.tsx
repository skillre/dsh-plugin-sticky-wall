/**
 * The fallback for creating an association.
 *
 * Dragging from a card's edge handle is the delightful path, but it is not
 * reachable for a keyboard user, a touch user who cannot hover, or a relation
 * between two cards that are far apart. The picker is the same operation with a
 * list: search, choose, done. It deliberately reuses the composer's scrim/sheet
 * vocabulary so it reads as the same product surface.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import type { Note } from '../types.js'
import { plainTextSummary } from './markdown.jsx'
import { SWATCHES } from './styles.js'
import type { Translate } from './text.js'

export interface LinkPickerProps {
  /** The note the relation starts from; excluded from the list. */
  source: Note
  /** Notes offered as targets; the wall has already filtered this to visible ones. */
  notes: readonly Note[]
  t: Translate
  onPick(note: Note): void
  onClose(): void
}

/** One pastel dot matching a note's colour; unknown keys fall back to yellow. */
function colorOf(note: Note): string {
  return SWATCHES.find((swatch) => swatch.key === note.color)?.css ?? SWATCHES[0]!.css
}

export function LinkPicker({ source, notes, t, onPick, onClose }: LinkPickerProps): JSX.Element {
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement | null>(null)
  const initialFocus = useRef<Element | null>(typeof document === 'undefined' ? null : document.activeElement)

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const candidates = notes.filter((note) => note.id !== source.id)
    if (needle === '') return candidates
    return candidates.filter((note) => {
      return `${note.title} ${note.body} ${note.tags.join(' ')}`.toLowerCase().includes(needle)
    })
  }, [notes, query, source.id])

  // Focus the search box on open and give focus back to whatever opened the
  // picker on close. A dialog that drops the keyboard on the floor is a dead
  // end for anyone not using a pointer.
  useEffect(() => {
    searchRef.current?.focus()
    const previous = initialFocus.current
    return () => {
      if (previous instanceof HTMLElement && typeof previous.focus === 'function') previous.focus()
    }
  }, [])

  const pickFirst = (): void => {
    const first = visible[0]
    if (first !== undefined) onPick(first)
  }

  return (
    <div
      className="skw-scrim"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}
    >
      <div
        className="skw-sheet skw-picker"
        role="dialog"
        aria-modal="true"
        aria-label={t('linkPickerTitle')}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            onClose()
          }
        }}
      >
        <div className="skw-sheet-head">{t('linkPickerTitle')}</div>
        <div className="skw-sheet-body">
          <input
            ref={searchRef}
            className="skw-input"
            type="search"
            value={query}
            placeholder={t('linkPickerSearch')}
            aria-label={t('linkPickerSearch')}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                pickFirst()
              }
            }}
          />
          {visible.length === 0 ? (
            <p className="skw-picker-empty">{t('linkPickerEmpty')}</p>
          ) : (
            <div className="skw-picker-list" aria-label={t('linkPickerHint')}>
              {visible.map((note) => (
                <button
                  key={note.id}
                  className="skw-picker-item"
                  type="button"
                  data-color={note.color}
                  onClick={() => onPick(note)}
                >
                  <span className="skw-picker-dot" style={{ background: colorOf(note) }} aria-hidden="true" />
                  <span className="skw-picker-copy">
                    <span className="skw-picker-title">{note.title || plainTextSummary(note.body, 70)}</span>
                    {note.tags.length > 0 && <span className="skw-picker-tags">{note.tags.map((tag) => `#${tag}`).join(' ')}</span>}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="skw-sheet-foot">
          <span className="skw-hint">{source.title || plainTextSummary(source.body, 40)}</span>
          <span className="skw-spacer" />
          <button className="skw-btn" type="button" onClick={onClose}>{t('cancel')}</button>
        </div>
      </div>
    </div>
  )
}
