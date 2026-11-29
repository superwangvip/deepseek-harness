import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { FsTarget } from '@deepseek-ai/dsh-fs'
import LocalFileSystem from '@deepseek-ai/dsh-fs-local'
import { MAX_SUMMARY_CHARS, MAX_TITLE_CHARS } from '../src/limits.ts'
import { readFeature } from '../src/host/document.ts'
import { createFeature, repairIndex, setPhase, updateMeta } from '../src/host/operations.ts'
import type { OperationDeps } from '../src/host/operations.ts'
import { WorkspaceWriteQueue } from '../src/host/queue.ts'
import { buildFrame } from '../src/host/snapshot.ts'
import type { WorkspacePaths } from '../src/host/types.ts'

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

interface Fixture {
  readonly root: string
  readonly fs: LocalFileSystem
  readonly deps: OperationDeps
  readonly paths: WorkspacePaths
}

async function fixture(overrides: Partial<WorkspacePaths> = {}, fs?: LocalFileSystem): Promise<Fixture> {
  root = await mkdtemp(join(tmpdir(), 'dsh-sdd-workbench-'))
  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  const fileSystem = fs ?? new LocalFileSystem(context, { cwd: root, diffBasisMaxBytes: 8 * 1024 * 1024 })
  const specsPath = join(root, 'mai-specs')
  const roadmap = join(specsPath, 'ROADMAP.md')
  const paths: WorkspacePaths = {
    workspaceId: 'ws',
    rootPath: root,
    root: await fileSystem.resolve(root),
    specsPath,
    specs: await fileSystem.resolve(specsPath),
    deploymentReadOnly: false,
    layout: join(specsPath, 'FEATURE_LAYOUT.json'),
    roadmap,
    roadmapTarget: await fileSystem.resolve(roadmap),
    ...overrides,
  }
  return {
    root,
    fs: fileSystem,
    paths,
    deps: { fs: fileSystem, paths, queue: new WorkspaceWriteQueue(), warn: () => {} },
  }
}

const request = {
  workspaceId: 'ws',
  title: '终端面板',
  slug: 'terminal-panel',
  priority: 'P2',
  profile: 'standard',
  summary: '侧边栏终端',
}

describe('createFeature', () => {
  it('writes BRIEF, material index, and the planned ROADMAP row', async () => {
    const { deps, paths } = await fixture()
    const result = await createFeature(deps, request, new AbortController().signal)
    expect(result).toMatchObject({ status: 'created', feature: { id: '999', slug: 'terminal-panel' } })
    expect(await readFile(join(paths.specsPath, '999-terminal-panel/BRIEF.md'), 'utf8')).toContain('# 999: 终端面板')
    expect(await readFile(join(paths.specsPath, '999-terminal-panel/context/_INDEX.md'), 'utf8')).toContain('# 素材索引 — 999')
    expect(await readFile(paths.roadmap, 'utf8')).toContain('| 999 | [终端面板](999-terminal-panel/BRIEF.md) | standard | P2 | 侧边栏终端 |')
  })

  it('allocates the next number for a second Feature', async () => {
    const { deps } = await fixture()
    await createFeature(deps, request, new AbortController().signal)
    const second = await createFeature(deps, { ...request, slug: 'second' }, new AbortController().signal)
    expect(second).toMatchObject({ status: 'created', feature: { id: '998' } })
  })

  it('refuses legacy Feature- numbering', async () => {
    const { deps, paths } = await fixture()
    await mkdir(paths.specsPath, { recursive: true })
    await writeFile(paths.roadmap, '| 001 | Feature-001 |\n')
    expect(await createFeature(deps, request, new AbortController().signal)).toEqual({ status: 'legacy-numbering' })
  })

  it('rejects a title beyond the shared limit before creating anything', async () => {
    const { deps, paths } = await fixture()
    await expect(createFeature(deps, {
      ...request,
      title: 'x'.repeat(MAX_TITLE_CHARS + 1),
    }, new AbortController().signal)).rejects.toMatchObject({
      code: 'sddWorkbench/invalid-input',
      details: { field: 'title' },
    })
    await expect(readFile(paths.specsPath)).rejects.toThrow()
  })

  it('refuses while the initializer lock is held', async () => {
    const { deps, paths } = await fixture()
    await mkdir(join(paths.specsPath, '.feature-init.lock'), { recursive: true })
    await expect(createFeature(deps, request, new AbortController().signal))
      .rejects.toMatchObject({ code: 'sddWorkbench/locked' })
  })

  it('refuses a read-only deployment before creating any directory', async () => {
    const { deps, paths } = await fixture({ deploymentReadOnly: true })
    await expect(createFeature(deps, request, new AbortController().signal))
      .rejects.toMatchObject({ code: 'sddWorkbench/read-only' })
    await expect(readFile(paths.specsPath)).rejects.toThrow()
  })

  it('returns a directory conflict when the target appears after the number was chosen', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-sdd-workbench-race-'))
    context = new Context()
    context.baseUrl = pathToFileURL(root).href + '/'
    const fs = new RacingFs(context, { cwd: root, diffBasisMaxBytes: 8 * 1024 * 1024 }, join(root, 'mai-specs', '999-race', 'BRIEF.md'))
    const specsPath = join(root, 'mai-specs')
    const roadmap = join(specsPath, 'ROADMAP.md')
    const paths: WorkspacePaths = {
      workspaceId: 'ws',
      rootPath: root,
      root: await fs.resolve(root),
      specsPath,
      specs: await fs.resolve(specsPath),
      deploymentReadOnly: false,
      layout: join(specsPath, 'FEATURE_LAYOUT.json'),
      roadmap,
      roadmapTarget: await fs.resolve(roadmap),
    }
    const deps: OperationDeps = { fs, paths, queue: new WorkspaceWriteQueue(), warn: () => {} }
    const result = await createFeature(deps, { ...request, slug: 'race' }, new AbortController().signal)
    expect(result).toEqual({ status: 'conflict', path: join(specsPath, '999-race') })
    expect(await readFile(join(specsPath, '999-race/BRIEF.md'), 'utf8')).toBe('foreign\n')
  })
})

class RacingFs extends LocalFileSystem {
  private raced = false
  constructor(ctx: Context, config: { cwd: string; diffBasisMaxBytes: number }, private readonly briefPath?: string) {
    super(ctx, config)
  }

  override async resolve(path: string, opts?: { cwd?: string; signal?: AbortSignal }): Promise<FsTarget> {
    const target = await super.resolve(path, opts)
    if (!this.raced && this.briefPath !== undefined && path === this.briefPath) {
      this.raced = true
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, 'foreign\n')
    }
    return target
  }
}

describe('phase, metadata, and repair writes', () => {
  it('moves a Feature to 进行中 when its phase becomes dev', async () => {
    const { deps, paths, fs } = await fixture()
    await createFeature(deps, request, new AbortController().signal)
    const frame = await buildFrame(fs, paths, new AbortController().signal)
    const feature = frame.features[0]!
    const result = await setPhase(deps, {
      workspaceId: 'ws', featureId: '999', phase: 'dev',
      expected: { briefVersion: feature.briefVersion, roadmapVersion: feature.roadmapVersion! },
    }, new AbortController().signal)
    expect(result.status).toBe('applied')
    expect(await readFile(join(paths.specsPath, '999-terminal-panel/BRIEF.md'), 'utf8')).toContain('| Phase | dev |')
    const roadmap = await readFile(paths.roadmap, 'utf8')
    expect(roadmap.slice(roadmap.indexOf('## 进行中'))).toContain('| 999 | [终端面板](999-terminal-panel/BRIEF.md) |')
  })

  it('reports a stale BRIEF version without writing', async () => {
    const { deps, paths, fs } = await fixture()
    await createFeature(deps, request, new AbortController().signal)
    const frame = await buildFrame(fs, paths, new AbortController().signal)
    const feature = frame.features[0]!
    const result = await setPhase(deps, {
      workspaceId: 'ws', featureId: '999', phase: 'dev',
      expected: { briefVersion: 'stale', roadmapVersion: feature.roadmapVersion! },
    }, new AbortController().signal)
    expect(result).toEqual({ status: 'stale', file: 'brief' })
    expect(await readFile(join(paths.specsPath, '999-terminal-panel/BRIEF.md'), 'utf8')).toContain('| Phase | draft |')
  })

  it('rejects an unknown phase before writing BRIEF or ROADMAP', async () => {
    const { deps, paths, fs } = await fixture()
    await createFeature(deps, request, new AbortController().signal)
    const frame = await buildFrame(fs, paths, new AbortController().signal)
    const feature = frame.features[0]!
    const briefPath = join(paths.specsPath, '999-terminal-panel/BRIEF.md')
    const beforeBrief = await readFile(briefPath, 'utf8')
    const beforeRoadmap = await readFile(paths.roadmap, 'utf8')
    await expect(setPhase(deps, {
      workspaceId: 'ws', featureId: '999', phase: 'bogus' as never,
      expected: { briefVersion: feature.briefVersion, roadmapVersion: feature.roadmapVersion! },
    }, new AbortController().signal)).rejects.toMatchObject({
      code: 'sddWorkbench/invalid-input',
      details: { field: 'phase' },
    })
    expect(await readFile(briefPath, 'utf8')).toBe(beforeBrief)
    expect(await readFile(paths.roadmap, 'utf8')).toBe(beforeRoadmap)
  })

  it('edits title, priority, and summary while keeping an unknown phase', async () => {
    const { deps, paths, fs } = await fixture()
    await createFeature(deps, request, new AbortController().signal)
    const briefPath = join(paths.specsPath, '999-terminal-panel/BRIEF.md')
    await writeFile(briefPath, (await readFile(briefPath, 'utf8')).replace('| Phase | draft |', '| Phase | frozen |'))
    const frame = await buildFrame(fs, paths, new AbortController().signal)
    const feature = frame.features[0]!
    expect(feature.recognized).toBe(false)
    const result = await updateMeta(deps, {
      workspaceId: 'ws', featureId: '999',
      expected: { briefVersion: feature.briefVersion, roadmapVersion: feature.roadmapVersion! },
      title: '终端面板改', priority: 'P0', summary: '新说明',
    }, new AbortController().signal)
    expect(result.status).toBe('applied')
    const brief = await readFile(briefPath, 'utf8')
    expect(brief).toContain('# 999: 终端面板改')
    expect(brief).toContain('| Phase | frozen |')
    expect(brief).toContain('| 优先级 | P0 |')
    const roadmap = await readFile(paths.roadmap, 'utf8')
    expect(roadmap).toContain('[终端面板改](999-terminal-panel/BRIEF.md)')
    expect(roadmap).toContain('| 新说明 |')
    expect(roadmap.slice(0, roadmap.indexOf('## 进行中'))).toContain('| 999 |')
  })

  it('rejects an oversized metadata summary without writing either file', async () => {
    const { deps, paths, fs } = await fixture()
    await createFeature(deps, request, new AbortController().signal)
    const frame = await buildFrame(fs, paths, new AbortController().signal)
    const feature = frame.features[0]!
    const briefPath = join(paths.specsPath, '999-terminal-panel/BRIEF.md')
    const beforeBrief = await readFile(briefPath, 'utf8')
    const beforeRoadmap = await readFile(paths.roadmap, 'utf8')
    await expect(updateMeta(deps, {
      workspaceId: 'ws', featureId: '999',
      expected: { briefVersion: feature.briefVersion, roadmapVersion: feature.roadmapVersion! },
      summary: 'x'.repeat(MAX_SUMMARY_CHARS + 1),
    }, new AbortController().signal)).rejects.toMatchObject({
      code: 'sddWorkbench/invalid-input',
      details: { field: 'summary' },
    })
    expect(await readFile(briefPath, 'utf8')).toBe(beforeBrief)
    expect(await readFile(paths.roadmap, 'utf8')).toBe(beforeRoadmap)
  })

  it('repairs only the ROADMAP row from BRIEF', async () => {
    const { deps, paths, fs } = await fixture()
    await createFeature(deps, request, new AbortController().signal)
    const roadmapPath = paths.roadmap
    await writeFile(roadmapPath, (await readFile(roadmapPath, 'utf8')).replace('| standard | P2 |', '| simple | P2 |'))
    const frame = await buildFrame(fs, paths, new AbortController().signal)
    const feature = frame.features[0]!
    expect(feature.indexMismatch).toBe(true)
    const before = await readFile(join(paths.specsPath, '999-terminal-panel/BRIEF.md'), 'utf8')
    const result = await repairIndex(deps, {
      workspaceId: 'ws', featureId: '999', roadmapVersion: feature.roadmapVersion!,
    }, new AbortController().signal)
    expect(result.status).toBe('applied')
    expect(await readFile(roadmapPath, 'utf8')).toContain('| standard | P2 |')
    expect(await readFile(join(paths.specsPath, '999-terminal-panel/BRIEF.md'), 'utf8')).toBe(before)
  })
})

describe('document preview', () => {
  it('returns a registered artifact, a missing artifact, and an oversize artifact', async () => {
    const { deps, paths } = await fixture()
    await createFeature(deps, request, new AbortController().signal)
    const dir = join(paths.specsPath, '999-terminal-panel')
    await mkdir(join(dir, 'spec'), { recursive: true })
    await writeFile(join(dir, 'spec/PRD.md'), '# 需求\n')
    const ok = await readFeature(deps.fs, paths, {
      workspaceId: 'ws', featureId: '999', artifactId: 'prd',
    }, new AbortController().signal)
    expect(ok).toMatchObject({ status: 'ok', text: '# 需求\n' })
    expect(await readFeature(deps.fs, paths, {
      workspaceId: 'ws', featureId: '999', artifactId: 'design',
    }, new AbortController().signal)).toMatchObject({ status: 'not-found' })

    await mkdir(join(dir, 'test'), { recursive: true })
    await writeFile(join(dir, 'test/TEST_PLAN.md'), 'x'.repeat(1024 * 1024 + 1))
    expect(await readFeature(deps.fs, paths, {
      workspaceId: 'ws', featureId: '999', artifactId: 'test-plan',
    }, new AbortController().signal)).toMatchObject({ status: 'too-large', limit: 1024 * 1024 })
  })

  it('refuses an artifact that is a symlink', async () => {
    const { deps, paths } = await fixture()
    await createFeature(deps, request, new AbortController().signal)
    const dir = join(paths.specsPath, '999-terminal-panel')
    await mkdir(join(dir, 'spec'), { recursive: true })
    await writeFile(join(dir, 'outside.md'), '# outside\n')
    await symlink(join(dir, 'outside.md'), join(dir, 'spec/PRD.md'))
    await expect(readFeature(deps.fs, paths, {
      workspaceId: 'ws', featureId: '999', artifactId: 'prd',
    }, new AbortController().signal)).rejects.toMatchObject({ code: 'sddWorkbench/invalid-input' })
  })
})

describe('empty Workspace', () => {
  it('renders an empty frame when mai-specs is absent', async () => {
    const { fs, paths } = await fixture()
    const frame = await buildFrame(fs, paths, new AbortController().signal)
    expect(frame).toMatchObject({ features: [], specsExist: false, degraded: false })
  })
})

describe('duplicate Feature ids', () => {
  it('marks the visible row and reports the hidden duplicate directory', async () => {
    const { deps, paths, fs } = await fixture()
    await createFeature(deps, request, new AbortController().signal)
    const source = join(paths.specsPath, '999-terminal-panel/BRIEF.md')
    const duplicate = join(paths.specsPath, '999-other')
    await mkdir(duplicate, { recursive: true })
    await writeFile(join(duplicate, 'BRIEF.md'), await readFile(source, 'utf8'))
    const frame = await buildFrame(fs, paths, new AbortController().signal)
    expect(frame.features).toHaveLength(1)
    expect(frame.features[0]?.problem).toContain('Duplicate Feature id 999')
    expect(frame.diagnostics).toContain('Duplicate Feature id 999: 999-other, 999-terminal-panel')
  })
})
