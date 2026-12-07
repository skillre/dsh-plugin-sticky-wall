// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LinkPicker } from '../src/client/link-picker.jsx'
import { en, textOf, type Translate } from '../src/client/text.js'
import type { Note } from '../src/types.js'

/**
 * The picker is the keyboard/touch path for creating a relation. It is a real
 * modal, so the contract is: the source is never offered, search narrows, Enter
 * takes the first match, and Escape/scrim close without creating anything.
 */

afterEach(cleanup)

const t: Translate = (key, params) => {
  const template = textOf(en, key)
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
}

function note(id: string, body: string, title = ''): Note {
  return {
    id,
    title,
    body,
    tags: [],
    color: 'yellow',
    pinned: false,
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    layout: null,
  }
}

const source = note('source', 'the source note')
const second = note('second', 'a second note', 'Second')
const third = note('third', 'a third note', 'Third')

function renderPicker(onPick = vi.fn(), onClose = vi.fn()) {
  render(<LinkPicker source={source} notes={[source, second, third]} t={t} onPick={onPick} onClose={onClose} />)
  return { onPick, onClose }
}

describe('LinkPicker', () => {
  it('never offers the source note and focuses the search field', () => {
    renderPicker()
    expect(screen.getByRole('dialog', { name: t('linkPickerTitle') })).toBeTruthy()
    // The footer names the source; the LIST must not offer it.
    expect(screen.queryByRole('button', { name: /the source note/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Second/ })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('searchbox'))
  })

  it('narrows by body, title or tag and picks the clicked note', () => {
    const { onPick } = renderPicker()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'third' } })
    expect(screen.queryByRole('button', { name: /Second/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Third/ }))
    expect(onPick).toHaveBeenCalledWith(third)
  })

  it('takes the first match on Enter', () => {
    const { onPick } = renderPicker()
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' })
    expect(onPick).toHaveBeenCalledWith(second)
  })

  it('closes on Escape and on a scrim press without picking', () => {
    const { onPick, onClose } = renderPicker()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    cleanup()
    const secondRun = renderPicker()
    fireEvent.mouseDown(document.querySelector('.skw-scrim') as HTMLElement)
    expect(secondRun.onClose).toHaveBeenCalledTimes(1)
    expect(secondRun.onPick).not.toHaveBeenCalled()
    expect(onPick).not.toHaveBeenCalled()
  })

  it('says so when nothing matches', () => {
    renderPicker()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing here' } })
    expect(screen.getByText(t('linkPickerEmpty'))).toBeTruthy()
  })
})
