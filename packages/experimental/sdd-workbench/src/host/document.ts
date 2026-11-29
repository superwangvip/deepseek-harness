/** Read one registered artifact for the browser preview. */

import { join } from 'node:path'
import type { FileSystem } from '@deepseek-ai/dsh-fs'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { MAX_DOCUMENT_BYTES } from '../limits.ts'
import type { DocumentResult, ReadDocumentRequest } from '../types.ts'
import { resolveFeaturePaths } from './io.ts'
import { readLayout } from './layout.ts'
import type { WorkspacePaths } from './types.ts'

/**
 * Resolve an artifact id through the server-side layout and read it with a byte bound.
 * @param fs - Host filesystem seam.
 * @param paths - Workspace paths.
 * @param request - Feature and artifact ids.
 * @param signal - request cancellation.
 * @returns the document, missing, or oversize result.
 */
export async function readFeature(
  fs: FileSystem, paths: WorkspacePaths, request: ReadDocumentRequest, signal: AbortSignal,
): Promise<DocumentResult> {
  const layout = await readLayout(fs, paths.layout, signal)
  const spec = layout.specs.find(item => item.id === request.artifactId)
  if (spec === undefined) {
    throw new RemoteError('sddWorkbench/invalid-input', `Unknown artifact: ${request.artifactId}`, { field: 'artifactId' })
  }
  const feature = await resolveFeaturePaths(fs, paths, request.featureId, signal)
  const path = join(feature.dir, spec.path)
  const pathInfo = await fs.lstat(path, undefined, signal)
  if (pathInfo === undefined) return { status: 'not-found', path }
  if (pathInfo.type === 'symlink') {
    throw new RemoteError('sddWorkbench/invalid-input', 'Artifact is a symlink', { field: 'artifactId' })
  }
  if (pathInfo.type !== 'file') return { status: 'not-found', path }
  const target = await fs.resolve(path, { signal })
  if (!fs.contains(feature.dirTarget, target)) {
    throw new RemoteError('sddWorkbench/invalid-input', 'Artifact escapes the Feature', { field: 'artifactId' })
  }
  const info = await fs.stat(target, signal)
  if (info === undefined) return { status: 'not-found', path }
  if (info.size !== undefined && info.size > MAX_DOCUMENT_BYTES) {
    return { status: 'too-large', path, bytes: info.size, limit: MAX_DOCUMENT_BYTES }
  }
  const text = await fs.readText(target, signal)
  return {
    status: 'ok',
    path,
    text,
    version: info.version,
    bytes: info.size ?? Buffer.byteLength(text, 'utf8'),
  }
}
