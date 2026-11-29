/** Wire types shared by the Host Remote and the browser panel. */

import type { Phase, RoadmapSection } from './phases.ts'

/** The registry key a Workspace is addressed by; opaque to this package. */
export type WorkspaceId = string

export type { Phase, RoadmapSection }

/** One artifact registered by `mai-specs/FEATURE_LAYOUT.json` or the default layout. */
export interface ArtifactSpec {
  readonly id: string
  readonly path: string
}

/** Artifact existence observed at snapshot time. */
export interface ArtifactState extends ArtifactSpec {
  readonly exists: boolean
  readonly bytes?: number
  readonly modifiedAt?: number
}

/** One Feature row: BRIEF is authoritative for metadata; ROADMAP supplies the section. */
export interface FeatureRow {
  readonly id: string
  readonly slug: string
  readonly title: string
  /** Raw value; unknown values stay verbatim and are never written back. */
  readonly phase: string
  readonly recognized: boolean
  readonly profile: string
  readonly priority: string
  readonly summary: string
  readonly section: RoadmapSection
  readonly indexMismatch: boolean
  readonly briefVersion: string
  readonly roadmapVersion: string | null
  readonly artifacts: readonly ArtifactState[]
  /** Present when BRIEF is unreadable or malformed; the row still renders. */
  readonly problem?: string
}

/** Every frame is a complete snapshot; clients replace, never merge. */
export interface FeatureListFrame {
  readonly revision: number
  readonly workspaceId: WorkspaceId
  readonly readOnly: boolean
  readonly degraded: boolean
  /** Whether `mai-specs` itself exists; an empty list distinguishes C-12 from C-13. */
  readonly specsExist: boolean
  readonly layout: readonly ArtifactSpec[]
  readonly diagnostics: readonly string[]
  readonly features: readonly FeatureRow[]
}

/** Versions the caller observed and expects to replace. */
export interface ExpectedVersions {
  readonly briefVersion: string
  readonly roadmapVersion: string
}

/** Outcome of a two-file metadata write. */
export type WriteResult =
  | { readonly status: 'applied'; readonly feature: FeatureRow }
  | { readonly status: 'index-out-of-sync'; readonly feature: FeatureRow; readonly cause: string }
  | { readonly status: 'stale'; readonly file: 'brief' | 'roadmap' }

/** Outcome of creating one Feature. */
export type CreateResult =
  | { readonly status: 'created'; readonly feature: FeatureRow }
  | { readonly status: 'conflict'; readonly path: string }
  | { readonly status: 'legacy-numbering' }
  | { readonly status: 'number-space-exhausted' }

/** Outcome of reading one artifact for preview. */
export type DocumentResult =
  | { readonly status: 'ok'; readonly path: string; readonly text: string; readonly version: string; readonly bytes: number }
  | { readonly status: 'not-found'; readonly path: string }
  | { readonly status: 'too-large'; readonly path: string; readonly bytes: number; readonly limit: number }

/** Requested new Feature. */
export interface CreateFeatureRequest {
  readonly workspaceId: WorkspaceId
  readonly title: string
  readonly slug: string
  readonly priority: string
  readonly profile: string
  readonly summary: string
  readonly background?: string
}

/** Requested phase transition. */
export interface PhaseRequest {
  readonly workspaceId: WorkspaceId
  readonly featureId: string
  readonly phase: Phase
  readonly expected: ExpectedVersions
}

/** Requested metadata edit; Profile is not editable. */
export interface MetaRequest {
  readonly workspaceId: WorkspaceId
  readonly featureId: string
  readonly expected: ExpectedVersions
  readonly title?: string
  readonly priority?: string
  readonly summary?: string
}

/** Requested ROADMAP row repair. */
export interface RepairRequest {
  readonly workspaceId: WorkspaceId
  readonly featureId: string
  readonly roadmapVersion: string
}

/** Requested document preview. */
export interface ReadDocumentRequest {
  readonly workspaceId: WorkspaceId
  readonly featureId: string
  readonly artifactId: string
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    'sddWorkbench/invalid-input': { readonly field: string }
    'sddWorkbench/not-found': { readonly featureId?: string; readonly path?: string }
    'sddWorkbench/read-only': { readonly path: string }
    'sddWorkbench/locked': { readonly lockPath: string }
    'sddWorkbench/too-large': { readonly path: string; readonly bytes: number; readonly limit: number }
    'sddWorkbench/io': { readonly code: string; readonly path?: string; readonly leftoverPath?: string }
  }
}
