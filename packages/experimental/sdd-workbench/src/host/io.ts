/** Guarded file reads, sandboxed writes, Feature path resolution, and error mapping. */

import { FsError } from '@deepseek-ai/dsh-fs'
import type { FileSystem, FsTarget, FsVersion } from '@deepseek-ai/dsh-fs'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { join } from 'node:path'
import type { FeaturePaths, ResolvedFile, WorkspacePaths } from './types.ts'

/** A missing file or Feature directory. */
export function notFound(name: string): RemoteError<'sddWorkbench/not-found'> {
  return new RemoteError('sddWorkbench/not-found', `Not found: ${name}`, { path: name })
}

/** Whether an error carries the given filesystem code. */
export function isFsCode(error: unknown, code: string): boolean {
  return error instanceof FsError && error.code === code
}

/** Whether an error is the given Remote code. */
export function isRemoteCode(error: unknown, code: string): boolean {
  return error instanceof RemoteError && error.code === code
}

/** The filesystem code of an error, or `UNKNOWN`. */
export function fsCodeOf(error: unknown): string {
  return error instanceof FsError ? error.code : 'UNKNOWN'
}

/**
 * Read one regular, non-symlink file with a byte bound.
 * @param fs - Host filesystem seam.
 * @param path - absolute path.
 * @param maxBytes - largest content accepted.
 * @param signal - request cancellation.
 * @returns the file with its version, or null when it is absent.
 */
export async function readGuardedFile(
  fs: FileSystem, path: string, maxBytes: number, signal: AbortSignal,
): Promise<ResolvedFile | null> {
  const pathInfo = await fs.lstat(path, undefined, signal)
  if (pathInfo === undefined) return null
  if (pathInfo.type === 'symlink') {
    throw new RemoteError('sddWorkbench/io', `Refusing symlink: ${path}`, { code: 'SYMLINK', path })
  }
  if (pathInfo.type !== 'file') {
    throw new RemoteError('sddWorkbench/io', `Not a regular file: ${path}`, { code: 'NOT_FILE', path })
  }
  const target = await fs.resolve(path, { signal })
  const info = await fs.stat(target, signal)
  if (info === undefined) return null
  if (info.size !== undefined && info.size > maxBytes) {
    throw new RemoteError('sddWorkbench/too-large', `File exceeds ${maxBytes} bytes: ${path}`, {
      path, bytes: info.size, limit: maxBytes,
    })
  }
  return { target, version: info.version, text: await fs.readText(target, signal) }
}

/** The subset of `SandboxExecutionPolicy` every mutation runs under. */
export interface WritePolicy {
  readonly mode: 'workspace-write'
  readonly workspaceRoot: string
}

/**
 * The explicit write policy: the target Workspace, or a refusal under a read-only deployment.
 * @param paths - Workspace paths.
 * @returns the policy passed with every mutation.
 */
export function writePolicy(paths: WorkspacePaths): WritePolicy {
  if (paths.deploymentReadOnly) {
    throw new RemoteError('sddWorkbench/read-only', 'The deployment is read-only', { path: paths.rootPath })
  }
  return { mode: 'workspace-write', workspaceRoot: paths.rootPath }
}

/**
 * Create a file or replace the version the caller read.
 * @param fs - Host filesystem seam.
 * @param paths - Workspace paths, which carry the write policy.
 * @param file - the read file, or null when the target must not exist.
 * @param target - resolved destination.
 * @param text - complete new content.
 * @param signal - request cancellation.
 * @returns the version the write produced.
 */
export async function writeTextGuarded(
  fs: FileSystem, paths: WorkspacePaths, file: ResolvedFile | null, target: FsTarget, text: string, signal: AbortSignal,
): Promise<FsVersion> {
  const expected = file === null
    ? { kind: 'createIfAbsent' as const }
    : { kind: 'replaceIfVersion' as const, version: file.version }
  return (await fs.writeText(target, text, expected, signal, writePolicy(paths))).version
}

/**
 * Create a new file that must not already exist.
 * @param fs - Host filesystem seam.
 * @param paths - Workspace paths.
 * @param path - absolute destination.
 * @param text - complete content.
 * @param signal - request cancellation.
 * @returns the version the write produced.
 */
export async function writeNew(
  fs: FileSystem, paths: WorkspacePaths, path: string, text: string, signal: AbortSignal,
): Promise<FsVersion> {
  const target = await fs.resolve(path, { signal })
  return writeTextGuarded(fs, paths, null, target, text, signal)
}

/**
 * List Feature-looking directories inside `mai-specs`; absence is an empty list.
 * @param fs - Host filesystem seam.
 * @param specs - resolved `mai-specs` target.
 * @param signal - request cancellation.
 * @returns direct child directory names.
 */
export async function listFeatureDirectories(fs: FileSystem, specs: FsTarget, signal: AbortSignal): Promise<string[]> {
  try {
    return (await fs.listDir(specs, signal))
      .filter(entry => entry.type === 'directory' && /^\d{3}-/.test(entry.name))
      .map(entry => entry.name)
  } catch (error) {
    if (isFsCode(error, 'FS_NOT_FOUND')) return []
    throw error
  }
}

/**
 * Resolve one Feature directory by number, refusing symlinks and duplicates.
 * @param fs - Host filesystem seam.
 * @param paths - Workspace paths.
 * @param featureId - three-digit id.
 * @param signal - request cancellation.
 * @returns paths of the Feature.
 */
export async function resolveFeaturePaths(
  fs: FileSystem, paths: WorkspacePaths, featureId: string, signal: AbortSignal,
): Promise<FeaturePaths> {
  if (!/^\d{3}$/.test(featureId)) {
    throw new RemoteError('sddWorkbench/invalid-input', `Invalid Feature id: ${featureId}`, { field: 'featureId' })
  }
  let entries
  try {
    entries = await fs.listDir(paths.specs, signal)
  } catch (error) {
    if (isFsCode(error, 'FS_NOT_FOUND')) throw notFound(featureId)
    throw error
  }
  const matches = entries.filter(entry => entry.type === 'directory' && entry.name.startsWith(`${featureId}-`))
  if (matches.length === 0) throw notFound(featureId)
  if (matches.length > 1) {
    throw new RemoteError('sddWorkbench/io', `Multiple directories use Feature id ${featureId}`, {
      code: 'DUPLICATE_FEATURE', path: paths.specsPath,
    })
  }
  const entry = matches[0]
  if (entry === undefined) throw notFound(featureId)
  const dir = join(paths.specsPath, entry.name)
  const dirInfo = await fs.lstat(dir, undefined, signal)
  if (dirInfo === undefined) throw notFound(featureId)
  if (dirInfo.type === 'symlink') {
    throw new RemoteError('sddWorkbench/io', `Refusing symlink: ${dir}`, { code: 'SYMLINK', path: dir })
  }
  if (dirInfo.type !== 'directory') throw notFound(featureId)
  const brief = join(dir, 'BRIEF.md')
  const briefTarget = await fs.resolve(brief, { signal })
  if (!fs.contains(paths.root, briefTarget)) {
    throw new RemoteError('sddWorkbench/invalid-input', 'BRIEF escapes the Workspace', { field: 'featureId' })
  }
  return { dir, dirTarget: entry.target, brief, briefTarget }
}

/**
 * Translate an unexpected filesystem failure into a Remote error.
 * @param error - the failure.
 * @param context - identifiers kept in the details.
 * @returns the Remote error to throw.
 */
export function mapError(
  error: unknown,
  context: { featureId?: string; path?: string; leftoverPath?: string },
): Error {
  if (error instanceof RemoteError) return error
  if (error instanceof FsError) {
    if (error.code === 'FS_PERMISSION_DENIED' || error.code === 'FS_SANDBOX_DENIED') {
      return new RemoteError('sddWorkbench/read-only', error.message, { path: context.path ?? '' }, { cause: error })
    }
    if (error.code === 'FS_NOT_FOUND' || error.code === 'FS_NOT_OBSERVED') {
      return new RemoteError('sddWorkbench/not-found', error.message, {
        ...context.featureId === undefined ? {} : { featureId: context.featureId },
        ...context.path === undefined ? {} : { path: context.path },
      }, { cause: error })
    }
    return new RemoteError('sddWorkbench/io', error.message, {
      code: error.code,
      ...context.path === undefined ? {} : { path: context.path },
      ...context.leftoverPath === undefined ? {} : { leftoverPath: context.leftoverPath },
    }, { cause: error })
  }
  return new RemoteError('sddWorkbench/io', messageOf(error), {
    code: 'UNKNOWN',
    ...context.path === undefined ? {} : { path: context.path },
    ...context.leftoverPath === undefined ? {} : { leftoverPath: context.leftoverPath },
  }, { cause: error })
}

/** A printable reason. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
