/** Host Remote for the SDD workbench panel. */

import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {
  CreateFeatureRequest, CreateResult, DocumentResult, FeatureListFrame, MetaRequest, PhaseRequest,
  ReadDocumentRequest, RepairRequest, WorkspaceId, WriteResult,
} from '../types.ts'
import { readFeature } from './document.ts'
import { createFeature, repairIndex, setPhase, updateMeta } from './operations.ts'
import type { OperationDeps } from './operations.ts'
import { WorkspaceWriteQueue } from './queue.ts'
import { buildFrame } from './snapshot.ts'
import type { WorkspacePaths } from './types.ts'
import { WorkspaceWatcher } from './watcher.ts'

/**
 * Serve the `sddWorkbench` Remote: a workspace-scoped Feature list stream,
 * document previews, and the four write operations.
 */
export default class SddWorkbenchController extends TypertRemoteService {
  static inject = ['typert', 'workspaceRegistry', 'fs']

  private readonly writeQueue = new WorkspaceWriteQueue()
  private readonly hubs = new Map<string, WorkspaceWatcher>()

  constructor(ctx: Context) {
    super(ctx, 'sddWorkbench', { namespace: 'sddWorkbench' })
    ctx.effect(() => () => {
      const closing = [...this.hubs.values()].map(hub => hub.close())
      this.hubs.clear()
      return Promise.allSettled(closing)
    }, 'sdd-workbench: watchers')
  }

  /**
   * Stream complete Feature-list frames for one Workspace.
   * @param workspaceId - Workspace whose `mai-specs` is shown.
   * @param signal - ends the stream.
   * @returns the baseline frame followed by every changed frame.
   */
  @Remote({ mode: 'stream' })
  async *follow(workspaceId: WorkspaceId, signal: AbortSignal): AsyncIterable<FeatureListFrame> {
    const paths = await this.pathsOf(workspaceId)
    yield* this.hubFor(paths).frames(signal)
  }

  /**
   * Read one registered artifact for preview.
   * @param request - Workspace, Feature, and artifact id.
   * @param signal - request cancellation.
   * @returns the document, a missing marker, or an oversize marker.
   */
  @Remote
  async readDocument(request: ReadDocumentRequest, signal: AbortSignal): Promise<DocumentResult> {
    const paths = await this.pathsOf(request.workspaceId)
    return readFeature(this.ctx.fs, paths, request, signal)
  }

  /**
   * Create one Feature under the initializer's lock and numbering rules.
   * @param request - form input.
   * @param signal - request cancellation.
   * @returns the created row or a documented refusal.
   */
  @Remote
  async createFeature(request: CreateFeatureRequest, signal: AbortSignal): Promise<CreateResult> {
    const paths = await this.pathsOf(request.workspaceId)
    return createFeature(this.deps(paths), request, signal)
  }

  /**
   * Change one Feature's phase and synchronize its ROADMAP row.
   * @param request - target phase and expected versions.
   * @param signal - request cancellation.
   * @returns the write outcome.
   */
  @Remote
  async setPhase(request: PhaseRequest, signal: AbortSignal): Promise<WriteResult> {
    const paths = await this.pathsOf(request.workspaceId)
    return setPhase(this.deps(paths), request, signal)
  }

  /**
   * Edit title, priority, or ROADMAP summary.
   * @param request - fields and expected versions.
   * @param signal - request cancellation.
   * @returns the write outcome.
   */
  @Remote
  async updateMeta(request: MetaRequest, signal: AbortSignal): Promise<WriteResult> {
    const paths = await this.pathsOf(request.workspaceId)
    return updateMeta(this.deps(paths), request, signal)
  }

  /**
   * Rewrite one ROADMAP row from BRIEF.
   * @param request - Feature id and the ROADMAP version the caller saw.
   * @param signal - request cancellation.
   * @returns the write outcome.
   */
  @Remote
  async repairIndex(request: RepairRequest, signal: AbortSignal): Promise<WriteResult> {
    const paths = await this.pathsOf(request.workspaceId)
    return repairIndex(this.deps(paths), request, signal)
  }

  private deps(paths: WorkspacePaths): OperationDeps {
    return {
      fs: this.ctx.fs,
      paths,
      queue: this.writeQueue,
      warn: (message) => { this.ctx.logger.warn(message) },
    }
  }

  private hubFor(paths: WorkspacePaths): WorkspaceWatcher {
    const existing = this.hubs.get(paths.workspaceId)
    if (existing !== undefined) return existing
    const hub = new WorkspaceWatcher(
      this.ctx.fs,
      paths,
      signal => buildFrame(this.ctx.fs, paths, signal),
      (message) => { this.ctx.logger.warn(message) },
      () => {
        if (this.hubs.get(paths.workspaceId) === hub) this.hubs.delete(paths.workspaceId)
      },
    )
    this.hubs.set(paths.workspaceId, hub)
    return hub
  }

  private async pathsOf(workspaceId: WorkspaceId): Promise<WorkspacePaths> {
    const registry = (this.ctx as unknown as { workspaceRegistry?: WorkspaceRegistryLike }).workspaceRegistry
    const workspace = registry?.get(workspaceId)
    if (workspace === undefined) throw new RemoteError('sddWorkbench/not-found', 'Workspace not found', {})
    const specsPath = join(workspace.path, 'mai-specs')
    const root = await this.ctx.fs.resolve(workspace.path, {})
    const specs = await this.ctx.fs.resolve(specsPath, {})
    if (!this.ctx.fs.contains(root, specs)) {
      throw new RemoteError('sddWorkbench/invalid-input', 'Path escapes the Workspace', { field: 'workspaceId' })
    }
    const optional = this.ctx as unknown as { get(name: string): unknown }
    const sandbox = optional.get('sandboxPolicy') as SandboxPolicyLike | undefined
    return {
      workspaceId,
      rootPath: workspace.path,
      root,
      specsPath,
      specs,
      deploymentReadOnly: sandbox?.defaultMode === 'read-only',
      layout: join(specsPath, 'FEATURE_LAYOUT.json'),
      roadmap: join(specsPath, 'ROADMAP.md'),
      roadmapTarget: await this.ctx.fs.resolve(join(specsPath, 'ROADMAP.md'), {}),
    }
  }
}

/** The one registry fact this Remote needs. */
interface WorkspaceRegistryLike {
  get(id: string): { readonly path: string } | undefined
}

/** The deployment-level authority the panel respects. */
interface SandboxPolicyLike {
  readonly defaultMode: string
}
