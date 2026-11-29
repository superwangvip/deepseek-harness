/** `FEATURE_LAYOUT.json` reading with the default artifact set as fallback. */

import type { FileSystem } from '@deepseek-ai/dsh-fs'
import type { ArtifactSpec } from '../types.ts'
import type { LayoutResult } from './types.ts'

/** Artifacts used when the layout file is absent, unreadable, or invalid (BR-06). */
export const DEFAULT_ARTIFACTS: readonly ArtifactSpec[] = [
  { id: 'prd', path: 'spec/PRD.md' },
  { id: 'design', path: 'design/TECH_DESIGN.md' },
  { id: 'test-plan', path: 'test/TEST_PLAN.md' },
  { id: 'design-review', path: 'review/design_review.md' },
  { id: 'code-review', path: 'review/code_review.md' },
]

const MAX_LAYOUT_BYTES = 64 * 1024

/**
 * Read the artifact registry.
 * @param fs - Host filesystem seam.
 * @param path - absolute `FEATURE_LAYOUT.json` path.
 * @param signal - request cancellation.
 * @returns registered artifacts and any diagnostic explaining a fallback.
 */
export async function readLayout(fs: FileSystem, path: string, signal: AbortSignal): Promise<LayoutResult> {
  let info
  try {
    info = await fs.lstat(path, undefined, signal)
  } catch (_error) {
    return { specs: DEFAULT_ARTIFACTS, diagnostics: ['FEATURE_LAYOUT.json is unreadable; using default artifact paths'] }
  }
  if (info === undefined) return { specs: DEFAULT_ARTIFACTS, diagnostics: [] }
  if (info.type === 'symlink' || info.type !== 'file' || (info.size ?? 0) > MAX_LAYOUT_BYTES) {
    return { specs: DEFAULT_ARTIFACTS, diagnostics: ['FEATURE_LAYOUT.json is not a readable regular file; using defaults'] }
  }
  try {
    const target = await fs.resolve(path, { signal })
    const parsed: unknown = JSON.parse(await fs.readText(target, signal))
    const artifacts = artifactsOf(parsed)
    if (artifacts === undefined) {
      return { specs: DEFAULT_ARTIFACTS, diagnostics: ['FEATURE_LAYOUT.json has no valid artifacts array; using defaults'] }
    }
    return { specs: artifacts, diagnostics: [] }
  } catch (error) {
    return { specs: DEFAULT_ARTIFACTS, diagnostics: [`FEATURE_LAYOUT.json is invalid: ${messageOf(error)}`] }
  }
}

function artifactsOf(value: unknown): readonly ArtifactSpec[] | undefined {
  if (value === null || typeof value !== 'object' || !('artifacts' in value)) return undefined
  const artifacts = (value as { artifacts?: unknown }).artifacts
  if (!Array.isArray(artifacts) || artifacts.length === 0) return undefined
  const specs: ArtifactSpec[] = []
  const ids = new Set<string>()
  for (const item of artifacts) {
    if (item === null || typeof item !== 'object') return undefined
    const { id, path } = item as { id?: unknown; path?: unknown }
    if (typeof id !== 'string' || id.trim() === '' || typeof path !== 'string' || !relativeInside(path)) return undefined
    if (ids.has(id)) return undefined
    ids.add(id)
    specs.push({ id, path })
  }
  return specs
}

function relativeInside(path: string): boolean {
  if (path.startsWith('/') || path.includes('\0') || path.includes('\\')) return false
  const parts = path.split('/')
  return parts.length > 0 && parts.every(part => part !== '' && part !== '.' && part !== '..')
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
