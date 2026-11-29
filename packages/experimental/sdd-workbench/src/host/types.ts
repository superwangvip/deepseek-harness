/** Host-only path and read vocabulary. */

import type { FsTarget, FsVersion } from '@deepseek-ai/dsh-fs'
import type { ArtifactSpec, WorkspaceId } from '../types.ts'

/** Every path one Remote call addresses inside a Workspace. */
export interface WorkspacePaths {
  readonly workspaceId: WorkspaceId
  /** Canonical Workspace root and its filesystem target. */
  readonly rootPath: string
  readonly root: FsTarget
  /** `mai-specs` path and target. */
  readonly specsPath: string
  readonly specs: FsTarget
  /** Deployment-level read-only authority (`DSH_PERMISSION_MODE=read-only`). */
  readonly deploymentReadOnly: boolean
  /** `FEATURE_LAYOUT.json` and `ROADMAP.md` paths. */
  readonly layout: string
  readonly roadmap: string
  readonly roadmapTarget: FsTarget
}

/** One file read together with the version a guarded write must replace. */
export interface ResolvedFile {
  readonly target: FsTarget
  readonly version: FsVersion
  readonly text: string
}

/** Artifact registry after reading the optional layout file. */
export interface LayoutResult {
  readonly specs: readonly ArtifactSpec[]
  readonly diagnostics: readonly string[]
}

/** Paths of one Feature directory. */
export interface FeaturePaths {
  readonly dir: string
  readonly dirTarget: FsTarget
  readonly brief: string
  readonly briefTarget: FsTarget
}
