import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { FeatureListFrame, FeatureRow } from '../src/types.ts'
import { WorkbenchStore } from '../src/client/store.ts'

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

function frame(features: readonly FeatureRow[], readOnly = false): FeatureListFrame {
  return {
    revision: 1, workspaceId: 'ws', readOnly, degraded: false, specsExist: true,
    layout: [], diagnostics: [], features,
  }
}

class FakeRemote {
  private queue: FeatureListFrame[] = []
  private wake: (() => void) | undefined
  readonly calls: string[] = []
  readonly phaseRequests: unknown[] = []
  readonly metaRequests: unknown[] = []
  createResult: unknown = { ok: true, value: { status: 'created', feature: row() } }
  phaseResult: unknown = { ok: true, value: { status: 'applied', feature: row({ phase: 'dev', section: 'active' }) } }

  follow(_workspaceId: string, signal: AbortSignal): AsyncIterable<FeatureListFrame> {
    return this.channel(signal)
  }

  push(value: FeatureListFrame): void {
    this.queue.push(value)
    this.wake?.()
    this.wake = undefined
  }

  async createFeature(): Promise<unknown> {
    this.calls.push('create')
    return this.createResult
  }

  async setPhase(request: unknown): Promise<unknown> {
    this.calls.push('phase')
    this.phaseRequests.push(request)
    return this.phaseResult
  }

  async updateMeta(request: unknown): Promise<unknown> {
    this.calls.push('meta')
    this.metaRequests.push(request)
    return this.phaseResult
  }

  async repairIndex(): Promise<unknown> {
    this.calls.push('repair')
    return this.phaseResult
  }

  async readDocument(): Promise<unknown> {
    return { ok: true, value: { status: 'not-found', path: 'spec/PRD.md' } }
  }

  private async *channel(signal: AbortSignal): AsyncGenerator<FeatureListFrame> {
    while (!signal.aborted) {
      const next = this.queue.shift()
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

function storeWith(remote: FakeRemote): WorkbenchStore {
  return new WorkbenchStore({ remote: { sddWorkbench: remote } } as unknown as Context)
}

describe('WorkbenchStore', () => {
  it('replaces the frame from the follow stream and keeps selection', async () => {
    const remote = new FakeRemote()
    const store = storeWith(remote)
    store.selectWorkspace('ws')
    remote.push(frame([row()]))
    await vi.waitFor(() => { expect(store.getSnapshot().status).toBe('ready') })
    store.selectFeature('999')
    expect(store.selected()?.title).toBe('SDD 工作台')
    remote.push(frame([row({ title: '新标题' })]))
    await vi.waitFor(() => { expect(store.selected()?.title).toBe('新标题') })
    store.dispose()
  })

  it('writes against the versions seen when the Feature was selected', async () => {
    const remote = new FakeRemote()
    const store = storeWith(remote)
    store.selectWorkspace('ws')
    remote.push(frame([row()]))
    await vi.waitFor(() => { expect(store.getSnapshot().status).toBe('ready') })
    store.selectFeature('999')
    remote.push(frame([row({ priority: 'P0', briefVersion: 'b2', roadmapVersion: 'r2' })]))
    await vi.waitFor(() => { expect(store.selected()?.priority).toBe('P0') })
    await store.saveMeta({ summary: '本地修改' })
    expect(remote.metaRequests[0]).toMatchObject({
      expected: { briefVersion: 'b1', roadmapVersion: 'r1' },
    })
    store.dispose()
  })

  it('adopts the refreshed versions after an explicit reload', async () => {
    const remote = new FakeRemote()
    const store = storeWith(remote)
    store.selectWorkspace('ws')
    remote.push(frame([row()]))
    await vi.waitFor(() => { expect(store.getSnapshot().status).toBe('ready') })
    store.selectFeature('999')
    const refreshed = row({ title: '外部标题', briefVersion: 'b2', roadmapVersion: 'r2' })
    remote.push(frame([refreshed]))
    await vi.waitFor(() => { expect(store.selected()?.title).toBe('外部标题') })
    store.dismissConflict()
    remote.push(frame([refreshed]))
    await vi.waitFor(() => {
      expect(store.getSnapshot().writeBase).toEqual({ briefVersion: 'b2', roadmapVersion: 'r2' })
    })
    await store.saveMeta({ summary: '本地修改' })
    expect(remote.metaRequests[0]).toMatchObject({
      expected: { briefVersion: 'b2', roadmapVersion: 'r2' },
    })
    store.dispose()
  })

  it('inserts and selects a created Feature', async () => {
    const remote = new FakeRemote()
    const store = storeWith(remote)
    store.selectWorkspace('ws')
    remote.push(frame([]))
    await vi.waitFor(() => { expect(store.getSnapshot().status).toBe('ready') })
    const outcome = await store.createFeature({
      title: 'SDD 工作台', slug: 'sdd-workbench-panel', priority: 'P1', profile: 'standard',
      summary: '侧边栏导航', background: '',
    })
    expect(outcome).toEqual({ kind: 'created', id: '999' })
    expect(store.getSnapshot().selectedId).toBe('999')
    expect(store.getSnapshot().notice).toMatchObject({ kind: 'created' })
    expect(store.getSnapshot().frame?.specsExist).toBe(true)
    store.dispose()
  })

  it('maps a stale phase write to a conflict and keeps the frame', async () => {
    const remote = new FakeRemote()
    remote.phaseResult = { ok: true, value: { status: 'stale', file: 'brief' } }
    const store = storeWith(remote)
    store.selectWorkspace('ws')
    remote.push(frame([row()]))
    await vi.waitFor(() => { expect(store.getSnapshot().status).toBe('ready') })
    store.selectFeature('999')
    expect(await store.savePhase('dev')).toEqual({ kind: 'stale' })
    expect(store.getSnapshot().conflict).toBe('stale')
    expect(store.getSnapshot().frame?.features[0]?.phase).toBe('draft')
    store.dispose()
  })

  it('maps a held initializer lock to the locked conflict', async () => {
    const remote = new FakeRemote()
    remote.phaseResult = {
      ok: false,
      error: { code: 'sddWorkbench/locked', message: 'held', details: { lockPath: 'x' } },
    }
    const store = storeWith(remote)
    store.selectWorkspace('ws')
    remote.push(frame([row()]))
    await vi.waitFor(() => { expect(store.getSnapshot().status).toBe('ready') })
    store.selectFeature('999')
    expect(await store.savePhase('dev')).toEqual({ kind: 'locked' })
    expect(store.getSnapshot().conflict).toBe('locked')
    store.dispose()
  })

  it('keeps the read-only refusal on a creation form failure', async () => {
    const remote = new FakeRemote()
    remote.createResult = {
      ok: false,
      error: { code: 'sddWorkbench/read-only', message: 'read only', details: { path: '/ws' } },
    }
    const store = storeWith(remote)
    store.selectWorkspace('ws')
    remote.push(frame([], true))
    await vi.waitFor(() => { expect(store.getSnapshot().status).toBe('ready') })
    const outcome = await store.createFeature({
      title: 'x', slug: 'x', priority: 'P1', profile: 'standard', summary: 's', background: '',
    })
    expect(outcome).toEqual({ kind: 'failed', key: 'readOnly' })
    store.dispose()
  })

  it('keeps the last frame during a manual refresh', async () => {
    const remote = new FakeRemote()
    const store = storeWith(remote)
    store.selectWorkspace('ws')
    remote.push(frame([row()]))
    await vi.waitFor(() => { expect(store.getSnapshot().status).toBe('ready') })
    store.refresh()
    expect(store.getSnapshot().status).toBe('ready')
    expect(store.getSnapshot().frame?.features).toHaveLength(1)
    store.dispose()
  })
})
