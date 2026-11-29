// @vitest-environment jsdom
/** Empty, loading, and read-only states of the workbench page. */

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { FeatureListFrame } from '../src/types.ts'
import { WorkbenchPage } from '../src/client/WorkbenchPage.tsx'
import type { WorkbenchPageProps } from '../src/client/WorkbenchPage.tsx'
import { WorkbenchStore } from '../src/client/store.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

function frame(overrides: Partial<FeatureListFrame> = {}): FeatureListFrame {
  return {
    revision: 1, workspaceId: 'ws', readOnly: false, degraded: false, specsExist: true,
    layout: [], diagnostics: [], features: [], ...overrides,
  }
}

/** A follow stream the test pushes frames into. */
class FakeRemote {
  private queued: FeatureListFrame[] = []
  private wake: (() => void) | undefined

  push(value: FeatureListFrame): void {
    this.queued.push(value)
    this.wake?.()
    this.wake = undefined
  }

  follow(_workspaceId: string, signal: AbortSignal): AsyncIterable<FeatureListFrame> {
    return this.channel(signal)
  }

  private async *channel(signal: AbortSignal): AsyncGenerator<FeatureListFrame> {
    while (!signal.aborted) {
      const next = this.queued.shift()
      if (next !== undefined) {
        yield next
        continue
      }
      await new Promise<void>((resolve) => {
        this.wake = resolve
        signal.addEventListener('abort', () => { resolve() }, { once: true })
      })
    }
  }
}

function page(remote: FakeRemote): WorkbenchPageProps {
  const workbench = new WorkbenchStore({ remote: { sddWorkbench: remote } } as unknown as Context)
  return {
    useWorkspaces: (selector: (snapshot: { items: unknown[] }) => unknown) =>
      selector({ items: [{ workspaceId: 'ws', title: 'WS', sessionIds: [] }] }),
    useWorkspaceAccess: () => true,
    mainSession: { subscribe: () => () => {}, getSnapshot: () => ({}) },
    workbench,
    t: (key: keyof typeof en) => en[key],
  } as unknown as WorkbenchPageProps
}

describe('WorkbenchPage states', () => {
  it('shows the loading state without a read-only banner before the first frame', () => {
    render(<WorkbenchPage {...page(new FakeRemote())} />)
    expect(screen.getByText(en.loading)).toBeTruthy()
    expect(screen.queryByText(en.readOnly)).toBeNull()
  })

  it('distinguishes missing mai-specs, empty specs, and an unselected list', async () => {
    const remote = new FakeRemote()
    render(<WorkbenchPage {...page(remote)} />)

    remote.push(frame({ specsExist: false }))
    expect(await screen.findByText(en.emptySpecs)).toBeTruthy()
    expect(screen.queryByText(en.noFeatures)).toBeNull()

    remote.push(frame({ specsExist: true, features: [] }))
    expect(await screen.findByText(en.noFeatures)).toBeTruthy()
    expect(screen.queryByText(en.emptySpecs)).toBeNull()

    remote.push(frame({
      specsExist: true,
      features: [{
        id: '999', slug: 'panel', title: '工作台', phase: 'draft', recognized: true,
        profile: 'standard', priority: 'P1', summary: '', section: 'planned', indexMismatch: false,
        briefVersion: 'b1', roadmapVersion: 'r1', artifacts: [],
      }],
    }))
    expect(await screen.findByText(en.selectFeatureHint)).toBeTruthy()
    expect(screen.queryByText(en.noFeatures)).toBeNull()
  })

  it('shows the read-only banner only once a frame marks the workspace read-only', async () => {
    const remote = new FakeRemote()
    render(<WorkbenchPage {...page(remote)} />)
    remote.push(frame({ readOnly: true, specsExist: false }))
    expect(await screen.findByText(en.readOnly)).toBeTruthy()
  })
})
