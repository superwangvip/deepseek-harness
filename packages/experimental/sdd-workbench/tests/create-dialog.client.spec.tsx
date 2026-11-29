// @vitest-environment jsdom
/** The creation form keeps its input across a locked submission (DT-08). */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CreateFeatureDialog } from '../src/client/CreateFeatureDialog.tsx'
import type { CreateOutcome } from '../src/client/store.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof en): string => en[key]

function dialog(onCreate: (draft: unknown) => Promise<CreateOutcome>, onClose: () => void) {
  return (
    <CreateFeatureDialog
      open
      readOnly={false}
      t={t}
      onClose={onClose}
      onCreate={onCreate}
    />
  )
}

describe('CreateFeatureDialog retry after lock', () => {
  it('keeps every field after a locked refusal and succeeds on retry', async () => {
    let outcome: CreateOutcome = { kind: 'failed', key: 'locked' }
    const onClose = vi.fn()
    const onCreate = vi.fn(async () => outcome)
    render(dialog(onCreate, onClose))

    fireEvent.change(screen.getByLabelText(en.titleLabel), { target: { value: 'panel-alpha' } })
    fireEvent.change(screen.getByLabelText(en.summaryFieldLabel), { target: { value: '一句话描述' } })
    fireEvent.change(screen.getByLabelText(en.backgroundLabel), { target: { value: '背景' } })
    const create = screen.getByRole('button', { name: en.create })
    fireEvent.click(create)

    await vi.waitFor(() => { expect(screen.getByText(en.locked)).toBeTruthy() })
    expect(onCreate).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText<HTMLInputElement>(en.titleLabel).value).toBe('panel-alpha')
    expect(screen.getByLabelText<HTMLInputElement>(en.slugLabel).value).toBe('panel-alpha')
    expect(screen.getByLabelText<HTMLTextAreaElement>(en.summaryFieldLabel).value).toBe('一句话描述')
    expect(screen.getByLabelText<HTMLTextAreaElement>(en.backgroundLabel).value).toBe('背景')

    outcome = { kind: 'created', id: '999' }
    fireEvent.click(screen.getByRole('button', { name: en.create }))
    await vi.waitFor(() => { expect(onClose).toHaveBeenCalledTimes(1) })
    expect(onCreate).toHaveBeenCalledTimes(2)
  })
})
