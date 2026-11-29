/** Participation in the `my-create-feature` directory lock. */

import { mkdir, rmdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { notFound } from './io.ts'
import type { WorkspacePaths } from './types.ts'

const INIT_LOCK = '.feature-init.lock'

/** Options for one locked write. */
export interface LockOptions {
  /** Receives a release failure; the operation has already settled. */
  readonly warn: (message: string) => void
  readonly paths: WorkspacePaths
  /** Whether this operation may create `mai-specs` on the way to its lock. */
  readonly allowCreate: boolean
  readonly signal: AbortSignal
}

/**
 * Run one write under the same directory lock `my-create-feature` uses.
 * The deployment read-only authority is checked before any directory or lock
 * is created, so a read-only deployment leaves no empty `mai-specs` behind.
 * @param options - warning sink, paths, creation allowance, and cancellation.
 * @param fn - the operation to run while the lock is held.
 * @returns the operation's result.
 */
export async function withInitLock<T>(options: LockOptions, fn: () => Promise<T>): Promise<T> {
  const { warn, paths, allowCreate, signal } = options
  signal.throwIfAborted()
  if (paths.deploymentReadOnly) {
    throw new RemoteError('sddWorkbench/read-only', 'The deployment is read-only', { path: paths.rootPath })
  }
  if (allowCreate) {
    await mkdir(paths.specsPath, { recursive: true })
  } else if (await stat(paths.specsPath).catch(() => null) === null) {
    throw notFound('mai-specs')
  }
  const lockPath = join(paths.specsPath, INIT_LOCK)
  try {
    await mkdir(lockPath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new RemoteError('sddWorkbench/locked', `Another initializer holds ${lockPath}`, { lockPath })
    }
    throw error
  }
  try {
    return await fn()
  } finally {
    try {
      await rmdir(lockPath)
    } catch (error) {
      warn(`sdd-workbench: failed to release ${lockPath}: ${String(error)}`)
    }
  }
}
