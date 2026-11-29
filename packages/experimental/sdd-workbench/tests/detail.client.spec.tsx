// @vitest-environment jsdom
/** The detail editor keeps unsaved input until an explicit reload. */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FeatureRow } from '../src/types.ts'
import type { WriteOutcome } from '../src/client/store.ts'
import type { Translate } from '../src/client/FeatureList.tsx'
import { FeatureDetail } from '../src/client/FeatureDetail.tsx'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const t: Translate = key => en[key]

function row(overrides: Partial<FeatureRow> = {}): FeatureRow {
  return {
    id: '999',
    slug: 'sdd-workbench-panel',
    title: 'SDD 工作台',
    phase: 'draft',
    recognized: true,
    profile: 'standard',
    priority: 'P1',
    summary: '侧边栏导航',
    section: 'planned',
    indexMismatch: false,
    briefVersion: 'b1',
    roadmapVersion: 'r1',
    artifacts: [],
    ...overrides,
  }
}

function detail(
  feature: FeatureRow,
  resetToken = 0,
  onSaveMeta: (values: { title?: string; priority?: string; summary?: string }) => Promise<WriteOutcome>
    = vi.fn(async () => ({ kind: 'applied' as const })),
) {
  return (
    <FeatureDetail
      feature={feature}
      readOnly={false}
      busy={false}
      resetToken={resetToken}
      t={t}
      onOpenDocument={() => {}}
      onSavePhase={async () => ({ kind: 'applied' })}
      onSaveMeta={onSaveMeta}
      onRepair={async () => ({ kind: 'applied' })}
      onReload={() => {}}
    />
  )
}

describe('FeatureDetail draft', () => {
  it('keeps local edits when a frame arrives, and discards them on reload', () => {
    const { rerender } = render(detail(row()))
    const summary = screen.getByLabelText<HTMLTextAreaElement>(en.summaryLabel)
    fireEvent.change(summary, { target: { value: '本地草稿' } })

    const external = row({ title: '外部标题', priority: 'P0', summary: '磁盘说明' })
    rerender(detail(external))
    expect(screen.getByLabelText<HTMLTextAreaElement>(en.summaryLabel).value).toBe('本地草稿')
    expect(screen.getByLabelText<HTMLInputElement>(en.titleLabel).value).toBe('SDD 工作台')
    expect(screen.getByLabelText<HTMLSelectElement>(en.priorityLabel).value).toBe('P1')

    rerender(detail(external, 1))
    expect(screen.getByLabelText<HTMLTextAreaElement>(en.summaryLabel).value).toBe('磁盘说明')
    expect(screen.getByLabelText<HTMLInputElement>(en.titleLabel).value).toBe('外部标题')
    expect(screen.getByLabelText<HTMLSelectElement>(en.priorityLabel).value).toBe('P0')
  })

  it('keeps the draft and shows the failure when a save is refused', async () => {
    const save = vi.fn(async () => ({ kind: 'failed' as const, reason: 'boom' }))
    const { rerender } = render(detail(row(), 0, save))
    const summary = screen.getByLabelText<HTMLTextAreaElement>(en.summaryLabel)
    fireEvent.change(summary, { target: { value: '被拒绝的草稿' } })
    fireEvent.click(screen.getByRole('button', { name: en.save }))
    await vi.waitFor(() => { expect(screen.getByText('boom')).toBeTruthy() })
    expect(screen.getByLabelText<HTMLTextAreaElement>(en.summaryLabel).value).toBe('被拒绝的草稿')

    // A refused save leaves the draft untouched by later external frames too.
    rerender(detail(row({ summary: '磁盘说明' }), 0, save))
    expect(screen.getByLabelText<HTMLTextAreaElement>(en.summaryLabel).value).toBe('被拒绝的草稿')
  })

  it('disables the phase action and explains an unrecognized phase', () => {
    render(detail(row({ phase: 'archived', recognized: false, indexMismatch: true })))
    expect(screen.getByText(en.phaseUnknown)).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: en.phase }).disabled).toBe(true)
    // Metadata editing stays available for an unrecognized phase (AC-16).
    expect(screen.getByRole<HTMLButtonElement>('button', { name: en.save }).disabled).toBe(false)
  })
})
