/** Browser state for the SDD workbench: one follow stream and the write actions. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { Phase } from '../phases.ts'
import type {
  CreateFeatureRequest, CreateResult, DocumentResult, ExpectedVersions, FeatureListFrame, FeatureRow, MetaRequest, WriteResult,
} from '../types.ts'
import type { SddWorkbenchKey } from './locales.ts'

/** A write the panel must resolve before the next one. */
export type Conflict = 'stale' | 'index-out-of-sync' | 'locked'

/** A transient success line. */
export type WorkbenchNotice =
  | { readonly kind: 'created'; readonly id: string; readonly slug: string }
  | { readonly kind: 'saved' }
  | { readonly kind: 'repaired' }

/** Fields of the create dialog, retained across failures. */
export interface CreateDraft {
  title: string
  slug: string
  priority: string
  profile: string
  summary: string
  background: string
}

/** What the create dialog learns from a submission. */
export type CreateOutcome =
  | { readonly kind: 'created'; readonly id: string }
  | { readonly kind: 'failed'; readonly key: SddWorkbenchKey; readonly reason?: string }

/** What a phase or metadata dialog learns from a submission. */
export type WriteOutcome =
  | { readonly kind: 'applied' }
  | { readonly kind: 'stale' }
  | { readonly kind: 'out-of-sync' }
  | { readonly kind: 'locked' }
  | { readonly kind: 'failed'; readonly reason: string }

/** Everything one panel renders from. */
export interface WorkbenchState {
  workspaceId: string | undefined
  frame: FeatureListFrame | undefined
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | undefined
  selectedId: string | undefined
  query: string
  phaseFilter: Phase | undefined
  document: { readonly featureId: string; readonly artifactId: string; readonly result: DocumentResult } | undefined
  documentLoading: boolean
  busy: boolean
  conflict: Conflict | undefined
  notice: WorkbenchNotice | undefined
  message: string | undefined
  createDraft: CreateDraft | undefined
  /** Bumped by an explicit reload so the detail editor discards its draft. */
  resetRevision: number
  /** Versions captured when the selection or the last write established a baseline. */
  writeBase: ExpectedVersions | undefined
}

const INITIAL: WorkbenchState = {
  workspaceId: undefined,
  frame: undefined,
  status: 'idle',
  error: undefined,
  selectedId: undefined,
  query: '',
  phaseFilter: undefined,
  document: undefined,
  documentLoading: false,
  busy: false,
  conflict: undefined,
  notice: undefined,
  message: undefined,
  createDraft: undefined,
  resetRevision: 0,
  writeBase: undefined,
}

function versionsOf(feature: FeatureRow): ExpectedVersions | undefined {
  return feature.roadmapVersion === null
    ? undefined
    : { briefVersion: feature.briefVersion, roadmapVersion: feature.roadmapVersion }
}

/** The generated `sddWorkbench` Remote face used by this store. */
interface SddRemote {
  follow(workspaceId: string, signal: AbortSignal): AsyncIterable<FeatureListFrame>
  readDocument(request: { workspaceId: string; featureId: string; artifactId: string }): Promise<RemoteResult<DocumentResult>>
  createFeature(request: CreateFeatureRequest): Promise<RemoteResult<CreateResult>>
  setPhase(request: {
    workspaceId: string
    featureId: string
    phase: Phase
    expected: { briefVersion: string; roadmapVersion: string }
  }): Promise<RemoteResult<WriteResult>>
  updateMeta(request: MetaRequest): Promise<RemoteResult<WriteResult>>
  repairIndex(request: {
    workspaceId: string
    featureId: string
    roadmapVersion: string
  }): Promise<RemoteResult<WriteResult>>
}

/** Panel state and operations shared by every render of the main slot. */
export class WorkbenchStore {
  private readonly source = createSnapshotStore<WorkbenchState>(INITIAL)
  private stream: AbortController | undefined
  private disposed = false

  /**
   * @param ctx - browser context carrying the mounted Remote.
   */
  constructor(private readonly ctx: Context) {}

  /** Current snapshot for `useSyncExternalStore`. */
  readonly getSnapshot = (): WorkbenchState => this.source.getSnapshot()

  /** Subscribe to snapshot changes. */
  readonly subscribe = (listener: () => void): (() => void) => this.source.subscribe(listener)

  private get state(): WorkbenchState {
    return this.source.getSnapshot()
  }

  private set(patch: Partial<WorkbenchState>): void {
    this.source.update((draft) => { Object.assign(draft, patch) })
  }

  private remote(): SddRemote {
    return (this.ctx.remote as unknown as { sddWorkbench: SddRemote }).sddWorkbench
  }

  /**
   * Show one Workspace, or the empty state when none is available.
   * @param workspaceId - Workspace whose `mai-specs` is shown.
   */
  selectWorkspace(workspaceId: string | undefined): void {
    if (this.disposed) return
    if (workspaceId === undefined) {
      this.stopStream()
      this.set({ ...INITIAL })
      return
    }
    if (workspaceId === this.state.workspaceId) return
    this.stopStream()
    this.set({
      ...INITIAL,
      workspaceId,
      status: 'loading',
    })
    this.openStream(workspaceId)
  }

  /** Re-open the stream to pick up artifacts added in deeper directories. */
  refresh(): void {
    const workspaceId = this.state.workspaceId
    if (this.disposed || workspaceId === undefined) return
    this.set({ status: this.state.frame === undefined ? 'loading' : 'ready', error: undefined, notice: undefined })
    this.openStream(workspaceId)
  }

  private openStream(workspaceId: string): void {
    this.stopStream()
    const controller = new AbortController()
    this.stream = controller
    void this.consume(workspaceId, controller)
  }

  private stopStream(): void {
    this.stream?.abort()
    this.stream = undefined
  }

  private async consume(workspaceId: string, controller: AbortController): Promise<void> {
    try {
      for await (const frame of this.remote().follow(workspaceId, controller.signal)) {
        if (controller.signal.aborted || this.state.workspaceId !== workspaceId) return
        this.source.update((draft) => {
          draft.frame = frame
          draft.status = 'ready'
          draft.error = undefined
          if (draft.selectedId !== undefined) {
            const selected = frame.features.find(feature => feature.id === draft.selectedId)
            if (selected === undefined) {
              draft.selectedId = undefined
              draft.document = undefined
              draft.writeBase = undefined
            } else if (draft.writeBase === undefined) {
              draft.writeBase = versionsOf(selected)
            }
          }
        })
      }
      if (!controller.signal.aborted && this.state.workspaceId === workspaceId) {
        this.set({ status: 'error', error: 'The stream ended.' })
      }
    } catch (error) {
      if (!controller.signal.aborted && this.state.workspaceId === workspaceId) {
        this.set({ status: 'error', error: messageOf(error) })
      }
    }
  }

  /**
   * Select one Feature.
   * @param featureId - three-digit id.
   */
  selectFeature(featureId: string | undefined): void {
    const feature = this.state.frame?.features.find(candidate => candidate.id === featureId)
    this.set({
      selectedId: featureId,
      document: undefined,
      message: undefined,
      writeBase: feature === undefined ? undefined : versionsOf(feature),
    })
  }

  /** Close the document preview. */
  closeDocument(): void {
    this.set({ document: undefined })
  }

  /**
   * Set the case-insensitive search text.
   * @param query - raw input.
   */
  setQuery(query: string): void {
    this.set({ query })
  }

  /**
   * Set the phase filter, or clear it.
   * @param phase - recognized phase, or undefined.
   */
  setPhaseFilter(phase: Phase | undefined): void {
    this.set({ phaseFilter: phase })
  }

  /** Clear the transient success line. */
  clearNotice(): void {
    this.set({ notice: undefined })
  }

  /** Clear the latest failure line. */
  clearMessage(): void {
    this.set({ message: undefined })
  }

  /** Dismiss a conflict and discard the detail draft by reloading from disk. */
  dismissConflict(): void {
    this.set({
      conflict: undefined,
      resetRevision: this.state.resetRevision + 1,
      writeBase: undefined,
    })
    this.refresh()
  }

  /** Clear a conflict so the caller can retry its own request. */
  clearConflict(): void {
    this.set({ conflict: undefined })
  }

  /** The selected feature, when it is still in the last frame. */
  selected(): FeatureRow | undefined {
    const state = this.state
    return state.frame?.features.find(feature => feature.id === state.selectedId)
  }

  /**
   * Read one artifact.
   * @param artifactId - id registered by the layout.
   */
  async openDocument(artifactId: string): Promise<void> {
    const state = this.state
    const feature = this.selected()
    if (feature === undefined || state.workspaceId === undefined) return
    this.set({ documentLoading: true, message: undefined })
    try {
      const result = await this.remote().readDocument({
        workspaceId: state.workspaceId, featureId: feature.id, artifactId,
      })
      if (!result.ok) {
        this.set({ documentLoading: false, message: messageOf(result.error) })
        return
      }
      if (result.value.status === 'too-large') {
        this.set({ documentLoading: false, document: { featureId: feature.id, artifactId, result: result.value } })
        return
      }
      this.set({ documentLoading: false, document: { featureId: feature.id, artifactId, result: result.value } })
    } catch (error) {
      this.set({ documentLoading: false, message: messageOf(error) })
    }
  }

  /**
   * Move the selected Feature to another phase.
   * @param phase - target phase.
   */
  async savePhase(phase: Phase): Promise<WriteOutcome> {
    const state = this.state
    const feature = this.selected()
    const expected = state.writeBase
    if (state.workspaceId === undefined || feature === undefined) return { kind: 'failed', reason: 'no selection' }
    if (expected === undefined) return { kind: 'failed', reason: 'ROADMAP missing' }
    this.set({ busy: true, message: undefined, conflict: undefined })
    try {
      const result = await this.remote().setPhase({
        workspaceId: state.workspaceId,
        featureId: feature.id,
        phase,
        expected,
      })
      return this.settleWrite(result, feature.id)
    } catch (error) {
      return this.settleThrow(error)
    } finally {
      this.set({ busy: false })
    }
  }

  /**
   * Save title, priority, and summary for the selected Feature.
   * @param values - fields to send.
   */
  async saveMeta(values: { title?: string; priority?: string; summary?: string }): Promise<WriteOutcome> {
    const state = this.state
    const feature = this.selected()
    const expected = state.writeBase
    if (state.workspaceId === undefined || feature === undefined) return { kind: 'failed', reason: 'no selection' }
    if (expected === undefined) return { kind: 'failed', reason: 'ROADMAP missing' }
    this.set({ busy: true, message: undefined, conflict: undefined })
    try {
      const result = await this.remote().updateMeta({
        workspaceId: state.workspaceId,
        featureId: feature.id,
        expected,
        ...values,
      })
      const outcome = this.settleWrite(result, feature.id)
      if (outcome.kind === 'applied') this.set({ notice: { kind: 'saved' } })
      return outcome
    } catch (error) {
      return this.settleThrow(error)
    } finally {
      this.set({ busy: false })
    }
  }

  private settleWrite(result: RemoteResult<WriteResult>, featureId: string): WriteOutcome {
    if (!result.ok) return this.remoteFailure(result.error)
    const value = result.value
    if (value.status === 'stale') {
      this.set({ conflict: 'stale' })
      return { kind: 'stale' }
    }
    if (value.status === 'index-out-of-sync') {
      this.set({ conflict: 'index-out-of-sync' })
      return { kind: 'out-of-sync' }
    }
    this.replaceFeature(value.feature, featureId)
    return { kind: 'applied' }
  }

  private settleThrow(error: unknown): WriteOutcome {
    this.set({ message: messageOf(error) })
    return { kind: 'failed', reason: messageOf(error) }
  }

  /** Re-send the index repair for the selected Feature. */
  async repairIndex(): Promise<WriteOutcome> {
    const state = this.state
    const feature = this.selected()
    const expected = state.writeBase
    if (state.workspaceId === undefined || feature === undefined || expected === undefined) {
      return { kind: 'failed', reason: 'no selection' }
    }
    this.set({ busy: true, message: undefined })
    try {
      const result = await this.remote().repairIndex({
        workspaceId: state.workspaceId,
        featureId: feature.id,
        roadmapVersion: expected.roadmapVersion,
      })
      if (!result.ok) return this.remoteFailure(result.error)
      if (result.value.status === 'stale') {
        this.set({ conflict: 'stale' })
        return { kind: 'stale' }
      }
      if (result.value.status === 'index-out-of-sync') {
        this.set({ conflict: 'index-out-of-sync' })
        return { kind: 'out-of-sync' }
      }
      this.replaceFeature(result.value.feature, feature.id)
      this.set({ conflict: undefined, notice: { kind: 'repaired' } })
      return { kind: 'applied' }
    } catch (error) {
      return this.settleThrow(error)
    } finally {
      this.set({ busy: false })
    }
  }

  /** Retry an interrupted write by repairing the ROADMAP from BRIEF. */
  retryOutOfSync(): Promise<WriteOutcome> {
    return this.repairIndex()
  }

  /**
   * Create a Feature from the dialog's draft.
   * @param draft - form values.
   */
  async createFeature(draft: CreateDraft): Promise<CreateOutcome> {
    const workspaceId = this.state.workspaceId
    if (workspaceId === undefined) return { kind: 'failed', key: 'noWorkspace' }
    this.set({ busy: true, message: undefined })
    try {
      const result = await this.remote().createFeature({
        workspaceId,
        title: draft.title,
        slug: draft.slug,
        priority: draft.priority,
        profile: draft.profile,
        summary: draft.summary,
        ...draft.background.trim() === '' ? {} : { background: draft.background },
      })
      if (!result.ok) return this.createFailure(result.error)
      const value = result.value
      if (value.status === 'created') {
        this.insertFeature(value.feature)
        this.set({
          selectedId: value.feature.id,
          writeBase: versionsOf(value.feature),
          notice: { kind: 'created', id: value.feature.id, slug: value.feature.slug },
        })
        return { kind: 'created', id: value.feature.id }
      }
      if (value.status === 'conflict') return { kind: 'failed', key: 'conflictDirectory' }
      if (value.status === 'legacy-numbering') return { kind: 'failed', key: 'legacyNumbering' }
      return { kind: 'failed', key: 'exhausted' }
    } catch (error) {
      return { kind: 'failed', key: 'requestFailed', reason: messageOf(error) }
    } finally {
      this.set({ busy: false })
    }
  }

  private createFailure(error: { readonly code: string; readonly message: string; readonly details?: unknown }): CreateOutcome {
    if (error.code === 'sddWorkbench/locked') {
      this.set({ conflict: 'locked' })
      return { kind: 'failed', key: 'locked' }
    }
    if (error.code === 'sddWorkbench/read-only') return { kind: 'failed', key: 'readOnly' }
    if (error.code === 'sddWorkbench/invalid-input') {
      const field = (error.details as { field?: string } | undefined)?.field
      return { kind: 'failed', key: field === 'slug' ? 'invalidSlug' : 'requestFailed', reason: error.message }
    }
    return { kind: 'failed', key: 'requestFailed', reason: error.message }
  }

  private remoteFailure(error: { readonly code: string; readonly message: string }): WriteOutcome {
    if (error.code === 'sddWorkbench/locked') {
      this.set({ conflict: 'locked' })
      return { kind: 'locked' }
    }
    this.set({ message: error.message })
    return { kind: 'failed', reason: error.message }
  }

  private replaceFeature(feature: FeatureRow, featureId: string): void {
    this.source.update((draft) => {
      if (draft.frame === undefined) return
      draft.frame = {
        ...draft.frame,
        features: draft.frame.features.map(candidate => candidate.id === featureId ? feature : candidate),
      }
      if (draft.selectedId === featureId) {
        draft.selectedId = feature.id
        draft.writeBase = versionsOf(feature)
      }
    })
  }

  private insertFeature(feature: FeatureRow): void {
    this.source.update((draft) => {
      if (draft.frame === undefined) return
      draft.frame = {
        ...draft.frame,
        specsExist: true,
        features: [feature, ...draft.frame.features.filter(candidate => candidate.id !== feature.id)],
      }
    })
  }

  /** Stop the stream and release references. */
  dispose(): void {
    this.disposed = true
    this.stopStream()
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
