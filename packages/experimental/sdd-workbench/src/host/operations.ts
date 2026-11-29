/** Create, phase, metadata, and index-repair writes over `ctx.fs`. */

import { mkdir, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { FileSystem, FsTarget, FsVersion } from '@deepseek-ai/dsh-fs'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { isPhase, sectionOf } from '../phases.ts'
import { MAX_BACKGROUND_CHARS, MAX_BRIEF_BYTES, MAX_ROADMAP_BYTES, MAX_SUMMARY_CHARS, MAX_TITLE_CHARS } from '../limits.ts'
import type {
  CreateFeatureRequest, CreateResult, MetaRequest, PhaseRequest, RepairRequest, WriteResult,
} from '../types.ts'
import { parseBrief, renderMeta, renderTitle } from './brief.ts'
import {
  fsCodeOf, isFsCode, listFeatureDirectories, mapError, messageOf, notFound, readGuardedFile, resolveFeaturePaths,
  writePolicy, writeTextGuarded,
} from './io.ts'
import { withInitLock } from './lock.ts'
import { nextFeatureId, scanUsedNumbers, validSlug } from './numbering.ts'
import { appendRow, moveRow, parseRoadmap, renderRoadmap, RoadmapFormatError } from './roadmap.ts'
import type { RoadmapDoc } from './roadmap.ts'
import { buildRowById } from './snapshot.ts'
import { DEFAULT_ROADMAP, PRIORITIES, PROFILES, renderBriefTemplate, renderIndexTemplate } from './templates.ts'
import type { FeaturePaths, ResolvedFile, WorkspacePaths } from './types.ts'

/** Everything one operation needs from its owning service. */
export interface OperationDeps {
  readonly fs: FileSystem
  readonly paths: WorkspacePaths
  readonly queue: { run<T>(key: string, task: () => Promise<T>): Promise<T> }
  readonly warn: (message: string) => void
}

/**
 * Validate a creation request before any lock or directory is touched.
 * @param request - caller input.
 */
export function validateCreate(request: CreateFeatureRequest): void {
  if (request.title.trim() === '') throw invalid('title')
  if (request.title.trim().length > MAX_TITLE_CHARS) throw invalid('title')
  if (!validSlug(request.slug)) throw invalid('slug')
  if (!PRIORITIES.includes(request.priority as typeof PRIORITIES[number])) throw invalid('priority')
  if (!PROFILES.includes(request.profile as typeof PROFILES[number])) throw invalid('profile')
  if (request.summary.trim() === '') throw invalid('summary')
  if (request.summary.trim().length > MAX_SUMMARY_CHARS) throw invalid('summary')
  if ((request.background ?? '').length > MAX_BACKGROUND_CHARS) throw invalid('background')
}

/**
 * Validate a metadata edit before reading files.
 * @param request - caller input.
 */
export function validateMeta(request: MetaRequest): void {
  if (request.title === undefined && request.priority === undefined && request.summary === undefined) {
    throw invalid('title')
  }
  if (request.title !== undefined && request.title.trim() === '') throw invalid('title')
  if (request.title !== undefined && request.title.trim().length > MAX_TITLE_CHARS) throw invalid('title')
  if (request.summary !== undefined && request.summary.length > MAX_SUMMARY_CHARS) throw invalid('summary')
  if (request.priority !== undefined && !PRIORITIES.includes(request.priority as typeof PRIORITIES[number])) {
    throw invalid('priority')
  }
}

/**
 * Create one Feature, following the initializer's number and file contract.
 * @param deps - filesystem, paths, Workspace queue, and warning sink.
 * @param request - validated creation input.
 * @param signal - request cancellation.
 * @returns the created row, a directory conflict, or a numbering refusal.
 */
export async function createFeature(
  deps: OperationDeps, request: CreateFeatureRequest, signal: AbortSignal,
): Promise<CreateResult> {
  validateCreate(request)
  try {
    return await deps.queue.run(request.workspaceId, () => withInitLock({
      warn: deps.warn, paths: deps.paths, allowCreate: true, signal,
    }, async () => {
      const roadmapFile = await readGuardedFile(deps.fs, deps.paths.roadmap, MAX_ROADMAP_BYTES, signal)
      const dirs = await listFeatureDirectories(deps.fs, deps.paths.specs, signal)
      const scanned = scanUsedNumbers(dirs, roadmapFile?.text ?? '')
      if (scanned.legacy) return { status: 'legacy-numbering' } as const
      const id = nextFeatureId(scanned.used)
      if (id === undefined) return { status: 'number-space-exhausted' } as const
      return await tryCreate(deps, id, request, roadmapFile, signal)
    }))
  } catch (error) {
    throw mapError(error, { path: deps.paths.specsPath })
  }
}

async function tryCreate(
  deps: OperationDeps, id: string, request: CreateFeatureRequest, roadmapFile: ResolvedFile | null, signal: AbortSignal,
): Promise<CreateResult> {
  const dir = join(deps.paths.specsPath, `${id}-${request.slug}`)
  const briefPath = join(dir, 'BRIEF.md')
  const indexPath = join(dir, 'context', '_INDEX.md')
  if (await deps.fs.lstat(dir, undefined, signal) !== undefined) return { status: 'conflict', path: dir }
  // Reserving the directory with a non-recursive mkdir closes the window between
  // the scan and the first write: a concurrent creator now always yields EEXIST,
  // even when it has not written BRIEF yet (AC-07).
  try {
    await mkdir(dir)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return { status: 'conflict', path: dir }
    throw error
  }

  let briefTarget: FsTarget | undefined
  let indexTarget: FsTarget | undefined
  let briefVersion: FsVersion | undefined
  let indexVersion: FsVersion | undefined
  try {
    briefTarget = await deps.fs.resolve(briefPath, { signal })
    indexTarget = await deps.fs.resolve(indexPath, { signal })
    briefVersion = await writeTextGuarded(deps.fs, deps.paths, null, briefTarget, renderBriefTemplate(id, request), signal)
  } catch (error) {
    if (isFsCode(error, 'FS_NOT_OBSERVED')) return { status: 'conflict', path: dir }
    return await failed(deps, error, { featureId: id, path: dir }, briefTarget, briefVersion, indexTarget, indexVersion, signal)
  }
  try {
    indexVersion = await writeTextGuarded(deps.fs, deps.paths, null, indexTarget, renderIndexTemplate(id), signal)
  } catch (error) {
    if (isFsCode(error, 'FS_NOT_OBSERVED')) {
      await rollback(deps, dir, briefTarget, briefVersion, indexTarget, undefined, signal)
      return { status: 'conflict', path: dir }
    }
    return await failed(deps, error, { featureId: id, path: dir }, briefTarget, briefVersion, indexTarget, indexVersion, signal)
  }
  try {
    const doc = parseForWrite(roadmapFile?.text ?? DEFAULT_ROADMAP, deps.paths)
    const next = renderRoadmap(appendRow(doc, 'planned', {
      id, slug: request.slug, title: request.title, profile: request.profile,
      priority: request.priority, summary: request.summary, line: 0, section: 'planned',
    }))
    await writeTextGuarded(
      deps.fs, deps.paths, roadmapFile, deps.paths.roadmapTarget, next, signal,
    )
    return { status: 'created', feature: await buildRowById(deps.fs, deps.paths, id, signal) }
  } catch (error) {
    return await failed(deps, error, { featureId: id, path: dir }, briefTarget, briefVersion, indexTarget, indexVersion, signal)
  }
}

async function failed(
  deps: OperationDeps, error: unknown, context: { featureId: string; path: string },
  briefTarget: FsTarget | undefined, briefVersion: FsVersion | undefined,
  indexTarget: FsTarget | undefined, indexVersion: FsVersion | undefined, signal: AbortSignal,
): Promise<never> {
  const leftover = await rollback(deps, context.path, briefTarget, briefVersion, indexTarget, indexVersion, signal)
  throw mapError(error, { ...context, ...leftover === undefined ? {} : { leftoverPath: leftover } })
}

async function rollback(
  deps: OperationDeps, dir: string, briefTarget: FsTarget | undefined, briefVersion: FsVersion | undefined,
  indexTarget: FsTarget | undefined, indexVersion: FsVersion | undefined, signal: AbortSignal,
): Promise<string | undefined> {
  let leftover: string | undefined
  if (indexTarget !== undefined && indexVersion !== undefined) {
    try {
      await deps.fs.deleteFile(indexTarget, { version: indexVersion }, signal, writePolicy(deps.paths))
    } catch (error) {
      leftover = `${indexTarget.displayPath} (${messageOf(error)})`
    }
  }
  if (briefTarget !== undefined && briefVersion !== undefined) {
    try {
      await deps.fs.deleteFile(briefTarget, { version: briefVersion }, signal, writePolicy(deps.paths))
    } catch (error) {
      leftover = `${briefTarget.displayPath} (${messageOf(error)})`
    }
  }
  // The directory was reserved by this attempt; remove it when the rollback left
  // it empty. A foreign entry makes rmdir fail and keeps the path in details.
  try {
    await rmdir(join(dir, 'context'))
  } catch { /* absent or non-empty */ }
  try {
    await rmdir(dir)
  } catch (error) {
    leftover = `${dir} (${messageOf(error)})`
  }
  return leftover
}

/**
 * Move one Feature between phases and synchronize its ROADMAP row.
 * @param deps - operation dependencies.
 * @param request - phase, expected versions, and target id.
 * @param signal - request cancellation.
 * @returns applied, index-out-of-sync, or stale.
 */
export async function setPhase(deps: OperationDeps, request: PhaseRequest, signal: AbortSignal): Promise<WriteResult> {
  // Remote callers reach this function without the compiler's `Phase` check.
  if (!isPhase(request.phase)) throw invalid('phase')
  try {
    return await deps.queue.run(request.workspaceId, () => withInitLock({
      warn: deps.warn, paths: deps.paths, allowCreate: false, signal,
    }, async () => {
      const pair = await readPair(deps, request.featureId, request.expected, signal)
      if (pair.status === 'stale') return pair
      const nextBrief = renderMeta(pair.brief.text, 'Phase', request.phase)
      const nextRoadmap = renderRoadmap(moveRow(pair.doc, request.featureId, sectionOf(request.phase), {}))
      const stale = await writeFirst(deps, pair.feature, pair.brief, nextBrief, signal)
      if (stale !== undefined) return stale
      const roadmapFailure = await writeSecond(deps, pair.roadmap, nextRoadmap, signal)
      const feature = await buildRowById(deps.fs, deps.paths, request.featureId, signal)
      return roadmapFailure === undefined
        ? { status: 'applied', feature } as const
        : { status: 'index-out-of-sync', feature, cause: roadmapFailure } as const
    }))
  } catch (error) {
    throw mapError(error, { featureId: request.featureId, path: deps.paths.roadmap })
  }
}

/**
 * Edit title, priority, and ROADMAP summary. An unknown BRIEF phase does not
 * block the edit (AC-16); the row stays in its current section.
 * @param deps - operation dependencies.
 * @param request - fields and expected versions.
 * @param signal - request cancellation.
 * @returns applied, index-out-of-sync, or stale.
 */
export async function updateMeta(deps: OperationDeps, request: MetaRequest, signal: AbortSignal): Promise<WriteResult> {
  validateMeta(request)
  try {
    return await deps.queue.run(request.workspaceId, () => withInitLock({
      warn: deps.warn, paths: deps.paths, allowCreate: false, signal,
    }, async () => {
      const pair = await readPair(deps, request.featureId, request.expected, signal)
      if (pair.status === 'stale') return pair
      let nextBrief = pair.brief.text
      if (request.title !== undefined) nextBrief = renderTitle(nextBrief, request.title)
      if (request.priority !== undefined) nextBrief = renderMeta(nextBrief, '优先级', request.priority)
      const meta = parseBrief(nextBrief)
      if (meta === undefined) throw invalid('brief')
      const current = pair.doc.rows.find(row => row.id === request.featureId)
      const target = current === undefined
        ? undefined
        : (isPhase(meta.phase) ? sectionOf(meta.phase) : current.section)
      // Render both files before either write: a malformed target row must not
      // leave BRIEF updated with no index write attempted.
      const nextRoadmap = target === undefined
        ? undefined
        : renderRoadmap(moveRow(pair.doc, request.featureId, target, {
          title: meta.title,
          profile: meta.profile ?? 'standard',
          priority: meta.priority ?? 'P1',
          ...(request.summary === undefined ? {} : { summary: request.summary }),
        }))

      const stale = await writeFirst(deps, pair.feature, pair.brief, nextBrief, signal)
      if (stale !== undefined) return stale
      if (nextRoadmap === undefined) {
        return { status: 'applied', feature: await buildRowById(deps.fs, deps.paths, request.featureId, signal) } as const
      }
      const roadmapFailure = await writeSecond(deps, pair.roadmap, nextRoadmap, signal)
      const feature = await buildRowById(deps.fs, deps.paths, request.featureId, signal)
      return roadmapFailure === undefined
        ? { status: 'applied', feature } as const
        : { status: 'index-out-of-sync', feature, cause: roadmapFailure } as const
    }))
  } catch (error) {
    throw mapError(error, { featureId: request.featureId, path: deps.paths.roadmap })
  }
}

/**
 * Rewrite one ROADMAP row from BRIEF without touching BRIEF itself.
 * @param deps - operation dependencies.
 * @param request - Feature id and the ROADMAP version the caller saw.
 * @param signal - request cancellation.
 * @returns applied or stale.
 */
export async function repairIndex(deps: OperationDeps, request: RepairRequest, signal: AbortSignal): Promise<WriteResult> {
  try {
    return await deps.queue.run(request.workspaceId, () => withInitLock({
      warn: deps.warn, paths: deps.paths, allowCreate: false, signal,
    }, async () => {
      const featurePaths = await resolveFeaturePaths(deps.fs, deps.paths, request.featureId, signal)
      const brief = await readGuardedFile(deps.fs, featurePaths.brief, MAX_BRIEF_BYTES, signal)
      if (brief === null) throw notFound(request.featureId)
      const meta = parseBrief(brief.text)
      if (meta === undefined || !isPhase(meta.phase)) throw invalid('phase')
      const roadmap = await readGuardedFile(deps.fs, deps.paths.roadmap, MAX_ROADMAP_BYTES, signal)
      if (roadmap === null) throw notFound('ROADMAP.md')
      if (roadmap.version !== request.roadmapVersion) return { status: 'stale', file: 'roadmap' } as const
      const doc = parseForWrite(roadmap.text, deps.paths)
      const next = renderRoadmap(moveRow(doc, request.featureId, sectionOf(meta.phase), {
        title: meta.title,
        profile: meta.profile ?? 'standard',
        priority: meta.priority ?? 'P1',
      }))
      try {
        await writeTextGuarded(deps.fs, deps.paths, roadmap, deps.paths.roadmapTarget, next, signal)
      } catch (error) {
        throw mapError(error, { featureId: request.featureId, path: deps.paths.roadmap })
      }
      return { status: 'applied', feature: await buildRowById(deps.fs, deps.paths, request.featureId, signal) } as const
    }))
  } catch (error) {
    throw mapError(error, { featureId: request.featureId, path: deps.paths.roadmap })
  }
}

type Pair =
  | { readonly status: 'stale'; readonly file: 'brief' | 'roadmap' }
  | {
    readonly status: 'ok'
    readonly feature: FeaturePaths
    readonly brief: ResolvedFile
    readonly roadmap: ResolvedFile
    readonly doc: RoadmapDoc
  }

async function readPair(
  deps: OperationDeps, featureId: string, expected: { briefVersion: string; roadmapVersion: string }, signal: AbortSignal,
): Promise<Pair> {
  const feature = await resolveFeaturePaths(deps.fs, deps.paths, featureId, signal)
  const brief = await readGuardedFile(deps.fs, feature.brief, MAX_BRIEF_BYTES, signal)
  const roadmap = await readGuardedFile(deps.fs, deps.paths.roadmap, MAX_ROADMAP_BYTES, signal)
  if (brief === null || roadmap === null) throw notFound(featureId)
  if (brief.version !== expected.briefVersion) return { status: 'stale', file: 'brief' }
  if (roadmap.version !== expected.roadmapVersion) return { status: 'stale', file: 'roadmap' }
  return { status: 'ok', feature, brief, roadmap, doc: parseForWrite(roadmap.text, deps.paths) }
}

async function writeFirst(
  deps: OperationDeps, feature: FeaturePaths, brief: ResolvedFile, text: string, signal: AbortSignal,
): Promise<WriteResult | undefined> {
  try {
    await writeTextGuarded(deps.fs, deps.paths, brief, feature.briefTarget, text, signal)
    return undefined
  } catch (error) {
    if (isFsCode(error, 'FS_STALE_VERSION')) return { status: 'stale', file: 'brief' }
    throw mapError(error, { path: feature.brief })
  }
}

async function writeSecond(
  deps: OperationDeps, roadmap: ResolvedFile, text: string, signal: AbortSignal,
): Promise<string | undefined> {
  try {
    await writeTextGuarded(deps.fs, deps.paths, roadmap, deps.paths.roadmapTarget, text, signal)
    return undefined
  } catch (error) {
    return fsCodeOf(error)
  }
}

function parseForWrite(text: string, paths: WorkspacePaths): RoadmapDoc {
  try {
    return parseRoadmap(text)
  } catch (error) {
    if (error instanceof RoadmapFormatError) {
      throw new RemoteError('sddWorkbench/io', error.message, { code: 'ROADMAP_INVALID', path: paths.roadmap }, { cause: error })
    }
    throw error
  }
}

function invalid(field: string): RemoteError<'sddWorkbench/invalid-input'> {
  return new RemoteError('sddWorkbench/invalid-input', `Invalid ${field}`, { field })
}
