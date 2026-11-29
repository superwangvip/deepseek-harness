/** Complete Feature-list snapshots assembled from BRIEF, ROADMAP, and the layout. */

import { access, constants, stat as localStat } from 'node:fs/promises'
import { join } from 'node:path'
import type { FileSystem, FsDirEntry } from '@deepseek-ai/dsh-fs'
import { isPhase, sectionOf } from '../phases.ts'
import type { RoadmapSection } from '../phases.ts'
import { MAX_BRIEF_BYTES, MAX_FEATURES, MAX_ROADMAP_BYTES, READ_CONCURRENCY } from '../limits.ts'
import type { ArtifactState, FeatureListFrame, FeatureRow } from '../types.ts'
import { parseBrief } from './brief.ts'
import { isFsCode, isRemoteCode, messageOf, readGuardedFile } from './io.ts'
import { readLayout } from './layout.ts'
import { parseRoadmap } from './roadmap.ts'
import type { RoadmapDoc } from './roadmap.ts'
import type { LayoutResult, WorkspacePaths } from './types.ts'

class MissingBrief extends Error {
  override readonly name = 'MissingBrief'
}

/** Run `fn` over items with at most `limit` promises in flight. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++
      if (index >= items.length) return
      const item = items[index]
      if (item === undefined) return
      results[index] = await fn(item)
    }
  })
  await Promise.all(workers)
  return results
}

/**
 * Build one complete frame for a Workspace.
 * @param fs - Host filesystem seam.
 * @param paths - Workspace paths.
 * @param signal - rebuild cancellation.
 * @returns the snapshot; unreadable rows carry a problem instead of failing the frame.
 */
export async function buildFrame(fs: FileSystem, paths: WorkspacePaths, signal: AbortSignal): Promise<FeatureListFrame> {
  const diagnostics: string[] = []
  let roadmapFile = null
  try {
    roadmapFile = await readGuardedFile(fs, paths.roadmap, MAX_ROADMAP_BYTES, signal)
  } catch (error) {
    if (!isRemoteCode(error, 'sddWorkbench/too-large')) throw error
    diagnostics.push(`ROADMAP too large: ${messageOf(error)}`)
  }
  let roadmap: RoadmapDoc | undefined
  if (roadmapFile !== null) {
    try {
      roadmap = parseRoadmap(roadmapFile.text)
    } catch (error) {
      diagnostics.push(`ROADMAP unreadable: ${messageOf(error)}`)
    }
  }
  const layout = await readLayout(fs, paths.layout, signal)

  let entries: FsDirEntry[] = []
  let specsExist = true
  try {
    entries = await fs.listDir(paths.specs, signal)
  } catch (error) {
    if (!isFsCode(error, 'FS_NOT_FOUND')) throw error
    specsExist = false
  }
  const dirs = entries.filter(entry => entry.type === 'directory' && /^\d{3}-/.test(entry.name))
    .sort((left, right) => left.name.localeCompare(right.name))
  if (dirs.length > MAX_FEATURES) diagnostics.push(`Only the first ${MAX_FEATURES} Features are shown`)
  const rows = await mapLimit(dirs.slice(0, MAX_FEATURES), READ_CONCURRENCY, async (entry) => {
    try {
      return await readFeatureRow(fs, entry, paths, roadmap, roadmapFile?.version ?? null, layout, signal)
    } catch (error) {
      if (error instanceof MissingBrief) return undefined
      return unreadableRow(entry, roadmap, roadmapFile?.version ?? null, error)
    }
  })
  const duplicates = duplicateIds(dirs)
  for (const [id, names] of duplicates) {
    diagnostics.push(`Duplicate Feature id ${id}: ${names.join(', ')}`)
  }
  const ordered = orderRows(
    rows.filter((row): row is FeatureRow => row !== undefined)
      .map(row => markDuplicate(row, duplicates.get(row.id))),
    roadmap,
  )
  return {
    revision: 0,
    workspaceId: paths.workspaceId,
    readOnly: paths.deploymentReadOnly || !(await writableHint(paths)),
    degraded: false,
    specsExist,
    layout: layout.specs,
    diagnostics: [...layout.diagnostics, ...diagnostics],
    features: ordered,
  }
}

function duplicateIds(entries: readonly FsDirEntry[]): Map<string, string[]> {
  const byId = new Map<string, string[]>()
  for (const entry of entries) {
    const id = entry.name.slice(0, 3)
    const names = byId.get(id)
    if (names === undefined) byId.set(id, [entry.name])
    else names.push(entry.name)
  }
  for (const [id, names] of byId) {
    if (names.length < 2) byId.delete(id)
  }
  return byId
}

function markDuplicate(row: FeatureRow, names: readonly string[] | undefined): FeatureRow {
  if (names === undefined) return row
  const detail = `Duplicate Feature id ${row.id}: ${names.join(', ')}`
  return { ...row, problem: row.problem === undefined ? detail : `${row.problem}; ${detail}` }
}

function orderRows(rows: readonly FeatureRow[], roadmap: RoadmapDoc | undefined): FeatureRow[] {
  const listed: FeatureRow[] = []
  const used = new Set<string>()
  const order: RoadmapSection[] = ['planned', 'active', 'done']
  for (const section of order) {
    for (const roadmapRow of roadmap?.rows ?? []) {
      if (roadmapRow.section !== section) continue
      const row = rows.find(candidate => candidate.id === roadmapRow.id)
      if (row === undefined || used.has(row.id)) continue
      listed.push(row)
      used.add(row.id)
    }
  }
  const unlisted = rows.filter(row => !used.has(row.id)).sort((left, right) => right.id.localeCompare(left.id))
  return [...listed, ...unlisted]
}

async function readFeatureRow(
  fs: FileSystem, entry: FsDirEntry, paths: WorkspacePaths, roadmap: RoadmapDoc | undefined, roadmapVersion: string | null,
  layout: LayoutResult, signal: AbortSignal,
): Promise<FeatureRow> {
  const id = entry.name.slice(0, 3)
  const slug = entry.name.slice(4)
  const dir = join(paths.specsPath, entry.name)
  const brief = await readGuardedFile(fs, join(dir, 'BRIEF.md'), MAX_BRIEF_BYTES, signal)
  if (brief === null) throw new MissingBrief(entry.name)
  const meta = parseBrief(brief.text)
  if (meta === undefined) {
    return {
      id, slug, title: entry.name, phase: '', recognized: false, profile: '', priority: '', summary: '',
      section: roadmap?.rows.find(row => row.id === id)?.section ?? 'unlisted', indexMismatch: false,
      briefVersion: brief.version, roadmapVersion, artifacts: [],
      problem: 'BRIEF.md is missing its title or metadata table',
    }
  }
  const roadmapRow = roadmap?.rows.find(row => row.id === id)
  const phase = meta.phase ?? ''
  const recognized = isPhase(phase)
  const profile = meta.profile ?? ''
  const priority = meta.priority ?? ''
  const expectedSection = recognized ? sectionOf(phase) : roadmapRow?.section
  const indexMismatch = roadmapRow !== undefined && (
    (expectedSection !== undefined && roadmapRow.section !== expectedSection)
    || roadmapRow.profile !== profile
    || roadmapRow.priority !== priority
    || roadmapRow.title !== meta.title
  )
  return {
    id,
    slug,
    title: meta.title,
    phase,
    recognized,
    profile,
    priority,
    summary: meta.summary ?? '',
    section: roadmapRow?.section ?? 'unlisted',
    indexMismatch,
    briefVersion: brief.version,
    roadmapVersion,
    artifacts: await artifactStates(fs, dir, layout, signal),
  }
}

/** Resolve one Feature as a row after a write. */
export async function buildRowById(
  fs: FileSystem, paths: WorkspacePaths, featureId: string, signal: AbortSignal,
): Promise<FeatureRow> {
  const layout = await readLayout(fs, paths.layout, signal)
  let roadmap = undefined
  let roadmapVersion: string | null = null
  const roadmapFile = await readGuardedFile(fs, paths.roadmap, MAX_ROADMAP_BYTES, signal)
  if (roadmapFile !== null) {
    roadmapVersion = roadmapFile.version
    try {
      roadmap = parseRoadmap(roadmapFile.text)
    } catch {
      roadmap = undefined
    }
  }
  const entries = await fs.listDir(paths.specs, signal)
  const entry = entries.find(candidate => candidate.type === 'directory' && candidate.name.startsWith(`${featureId}-`))
  if (entry === undefined) throw new Error(`Feature ${featureId} disappeared`)
  return readFeatureRow(fs, entry, paths, roadmap, roadmapVersion, layout, signal)
}

async function artifactStates(
  fs: FileSystem, dir: string, layout: LayoutResult, signal: AbortSignal,
): Promise<ArtifactState[]> {
  return await mapLimit(layout.specs, READ_CONCURRENCY, async (spec) => {
    const path = join(dir, spec.path)
    try {
      const target = await fs.resolve(path, { signal })
      const info = await fs.stat(target, signal)
      if (info === undefined) return { ...spec, exists: false }
      const modifiedAt = await localStat(path).then(value => value.mtimeMs).catch(() => undefined)
      return {
        ...spec,
        exists: true,
        ...info.size === undefined ? {} : { bytes: info.size },
        ...modifiedAt === undefined ? {} : { modifiedAt },
      }
    } catch {
      return { ...spec, exists: false }
    }
  })
}

function unreadableRow(
  entry: FsDirEntry, roadmap: RoadmapDoc | undefined, roadmapVersion: string | null, error: unknown,
): FeatureRow {
  const id = entry.name.slice(0, 3)
  return {
    id,
    slug: entry.name.slice(4),
    title: entry.name,
    phase: '',
    recognized: false,
    profile: '',
    priority: '',
    summary: '',
    section: roadmap?.rows.find(row => row.id === id)?.section ?? 'unlisted',
    indexMismatch: false,
    briefVersion: '',
    roadmapVersion,
    artifacts: [],
    problem: messageOf(error),
  }
}

/** Local-only advisory probe; the Host write path remains the authority. */
async function writableHint(paths: WorkspacePaths): Promise<boolean> {
  try {
    await access(paths.rootPath, constants.W_OK)
    return true
  } catch {
    return false
  }
}
