// @vitest-environment jsdom
/** Keyboard selection in the grouped Feature list (AC-14). */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FeatureListFrame, FeatureRow } from '../src/types.ts'
import { FeatureList } from '../src/client/FeatureList.tsx'
import type { Translate } from '../src/client/FeatureList.tsx'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const t: Translate = (key, params) => {
  const text = en[key]
  return params === undefined ? text : text.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))
}

function row(overrides: Partial<FeatureRow> = {}): FeatureRow {
  return {
    id: '999', slug: 'panel', title: '工作台', phase: 'draft', recognized: true,
    profile: 'standard', priority: 'P1', summary: '', section: 'planned', indexMismatch: false,
    briefVersion: 'b1', roadmapVersion: 'r1', artifacts: [], ...overrides,
  }
}

function list(selectedId: string | undefined, onSelect: (id: string) => void) {
  const frame: FeatureListFrame = {
    revision: 1, workspaceId: 'ws', readOnly: false, degraded: false, specsExist: true,
    layout: [], diagnostics: [],
    features: [
      row({ id: '999' }),
      row({ id: '998', section: 'active', phase: 'dev' }),
      row({ id: '997', section: 'done', phase: 'done' }),
    ],
  }
  return (
    <FeatureList
      frame={frame}
      query=""
      phaseFilter={undefined}
      selectedId={selectedId}
      t={t}
      onSelect={onSelect}
      onQueryChange={() => {}}
      onPhaseFilterChange={() => {}}
      onClearFilters={() => {}}
    />
  )
}

describe('FeatureList keyboard selection', () => {
  it('arrow keys move focus and update the selection and aria-selected', () => {
    const onSelect = vi.fn()
    const { rerender } = render(list('999', onSelect))
    const options = screen.getAllByRole('option')
    options[0]!.focus()
    expect(options[0]!.getAttribute('aria-selected')).toBe('true')

    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'ArrowDown' })
    expect(document.activeElement).toBe(options[1])
    expect(onSelect).toHaveBeenCalledWith('998')

    rerender(list('998', onSelect))
    const updated = screen.getAllByRole('option')
    expect(updated[1]!.getAttribute('aria-selected')).toBe('true')
    expect(updated[0]!.getAttribute('aria-selected')).toBe('false')

    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'ArrowUp' })
    expect(document.activeElement).toBe(updated[0])
    expect(onSelect).toHaveBeenCalledWith('999')
  })
})
