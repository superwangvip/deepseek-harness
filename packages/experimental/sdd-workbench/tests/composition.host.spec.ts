import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SandboxPolicyService from '@deepseek-ai/dsh-sandbox-policy'
import SandboxedFileSystem from '@deepseek-ai/dsh-fs-sandbox'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import SddWorkbenchController from '../src/index.ts'
import type {
  CreateFeatureRequest, CreateResult, FeatureListFrame, PhaseRequest, WriteResult,
} from '../src/types.ts'

let context: Context | undefined
let root: string | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

const WORKSPACE = 'loader-workspace'

const WorkspaceStub = {
  name: 'workspace-stub',
  apply(ctx: Context): void {
    const reflect = ctx.reflect as unknown as { provide(name: string, value: unknown): () => void }
    reflect.provide('workspaceRegistry', {
      get: (id: string) => id === WORKSPACE ? { path: root } : undefined,
    })
  },
}

async function composition(mode: 'workspace-write' | 'read-only'): Promise<SddWorkbenchController> {
  root = await mkdtemp(join(tmpdir(), 'dsh-sdd-workbench-loader-'))
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: 'cordis:@deepseek-ai/dsh-typert-registry'",
    "- name: 'cordis:@deepseek-ai/dsh-session-projection'",
    "- name: 'cordis:@deepseek-ai/dsh-sandbox-policy'",
    '  config:',
    `    mode: ${mode}`,
    `    workspaceRoot: ${JSON.stringify(root)}`,
    "- name: 'cordis:@deepseek-ai/dsh-fs-sandbox'",
    '  config:',
    `    cwd: ${JSON.stringify(root)}`,
    "- name: 'cordis:@deepseek-ai/dsh-sdd-workbench'",
  ].join('\n') + '\n')
  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(WorkspaceStub)
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  context.loader.builtins['@deepseek-ai/dsh-typert-registry'] = TypertRegistry
  context.loader.builtins['@deepseek-ai/dsh-session-projection'] = SessionProjectionRegistry
  context.loader.builtins['@deepseek-ai/dsh-sandbox-policy'] = SandboxPolicyService
  context.loader.builtins['@deepseek-ai/dsh-fs-sandbox'] = SandboxedFileSystem
  context.loader.builtins['@deepseek-ai/dsh-sdd-workbench'] = SddWorkbenchController
  await context.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
  await context.loader.await()
  return (context as unknown as { sddWorkbench: SddWorkbenchController }).sddWorkbench
}

interface ServiceFacade {
  follow(workspaceId: string, signal: AbortSignal): AsyncIterable<FeatureListFrame>
  createFeature(request: CreateFeatureRequest, signal: AbortSignal): Promise<CreateResult>
  setPhase(request: PhaseRequest, signal: AbortSignal): Promise<WriteResult>
}

async function service(mode: 'workspace-write' | 'read-only'): Promise<ServiceFacade> {
  return await composition(mode)
}

async function firstFrame(sdd: ServiceFacade, signal: AbortSignal): Promise<FeatureListFrame | undefined> {
  for await (const frame of sdd.follow(WORKSPACE, signal)) return frame
  return undefined
}

async function nextFrame(iterator: AsyncIterator<FeatureListFrame>): Promise<FeatureListFrame> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => { reject(new Error('frame timeout')) }, 5000)
    timer.unref()
  })
  try {
    const result = await Promise.race([iterator.next(), timeout])
    if (result.done || result.value === undefined) throw new Error('the follow stream ended')
    return result.value
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

async function nextResult(iterator: AsyncIterator<FeatureListFrame>): Promise<IteratorResult<FeatureListFrame>> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => { reject(new Error('stream did not end')) }, 5000)
    timer.unref()
  })
  try {
    return await Promise.race([iterator.next(), timeout])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

const createRequest = {
  workspaceId: WORKSPACE,
  title: 'SDD 工作台',
  slug: 'sdd-workbench-panel',
  priority: 'P1',
  profile: 'standard',
  summary: '侧边栏 Feature 导航',
}

describe('SDD workbench through the real Loader composition', () => {
  it('creates a Feature, streams it, and moves it with the phase write', async () => {
    const sdd = await service('workspace-write')
    const created = await sdd.createFeature(createRequest, new AbortController().signal)
    expect(created).toMatchObject({ status: 'created', feature: { id: '999', title: 'SDD 工作台' } })
    expect(await readFile(join(root!, 'mai-specs/999-sdd-workbench-panel/BRIEF.md'), 'utf8'))
      .toContain('| Phase | draft |')

    const controller = new AbortController()
    const frame = await firstFrame(sdd, controller.signal)
    controller.abort()
    if (frame === undefined) throw new Error('the follow stream yielded no baseline frame')
    expect(frame.specsExist).toBe(true)
    expect(frame.readOnly).toBe(false)
    expect(frame.features).toHaveLength(1)
    const feature = frame.features[0]
    if (feature === undefined) throw new Error('the baseline frame has no Feature')

    const moved = await sdd.setPhase({
      workspaceId: WORKSPACE,
      featureId: feature.id,
      phase: 'dev',
      expected: { briefVersion: feature.briefVersion, roadmapVersion: feature.roadmapVersion! },
    }, new AbortController().signal)
    expect(moved.status).toBe('applied')
    const roadmap = await readFile(join(root!, 'mai-specs/ROADMAP.md'), 'utf8')
    expect(roadmap.slice(roadmap.indexOf('## 进行中'))).toContain('| 999 | [SDD 工作台](999-sdd-workbench-panel/BRIEF.md) |')
    expect(await readFile(join(root!, 'mai-specs/999-sdd-workbench-panel/BRIEF.md'), 'utf8'))
      .toContain('| Phase | dev |')
  })

  it('publishes a frame when mai-specs and its first Feature appear', async () => {
    const sdd = await service('workspace-write')
    const controller = new AbortController()
    const iterator = sdd.follow(WORKSPACE, controller.signal)[Symbol.asyncIterator]()
    const baseline = await nextFrame(iterator)
    expect(baseline.specsExist).toBe(false)
    await sdd.createFeature(createRequest, new AbortController().signal)
    const created = await nextFrame(iterator)
    controller.abort()
    expect(created.features.map(feature => feature.id)).toEqual(['999'])
    expect(created.specsExist).toBe(true)
  })

  it('publishes an external BRIEF change as a new frame', async () => {
    const sdd = await service('workspace-write')
    await sdd.createFeature(createRequest, new AbortController().signal)
    const controller = new AbortController()
    const iterator = sdd.follow(WORKSPACE, controller.signal)[Symbol.asyncIterator]()
    const baseline = await nextFrame(iterator)
    expect(baseline.features[0]?.phase).toBe('draft')
    const brief = join(root!, 'mai-specs/999-sdd-workbench-panel/BRIEF.md')
    await writeFile(brief, (await readFile(brief, 'utf8')).replace('| Phase | draft |', '| Phase | ready |'))
    const changed = await nextFrame(iterator)
    controller.abort()
    expect(changed.features[0]?.phase).toBe('ready')
  })

  it('ends an idle follow stream when the service is disposed', async () => {
    const sdd = await service('workspace-write')
    const controller = new AbortController()
    const iterator = sdd.follow(WORKSPACE, controller.signal)[Symbol.asyncIterator]()
    await nextFrame(iterator)
    const current = context
    await current?.fiber.dispose()
    context = undefined
    const ended = await nextResult(iterator)
    expect(ended.done).toBe(true)
    controller.abort()
  })

  it('rejects an enum-external phase through the composed Remote with a stable code', async () => {
    const sdd = await service('workspace-write')
    const created = await sdd.createFeature(createRequest, new AbortController().signal)
    if (created.status !== 'created') throw new Error('the creation was refused')
    const brief = join(root!, 'mai-specs/999-sdd-workbench-panel/BRIEF.md')
    const roadmap = join(root!, 'mai-specs/ROADMAP.md')
    const beforeBrief = await readFile(brief, 'utf8')
    const beforeRoadmap = await readFile(roadmap, 'utf8')
    await expect(sdd.setPhase({
      workspaceId: WORKSPACE,
      featureId: '999',
      phase: 'bogus' as never,
      expected: { briefVersion: 'b1', roadmapVersion: 'r1' },
    }, new AbortController().signal)).rejects.toMatchObject({ code: 'sddWorkbench/invalid-input' })
    expect(await readFile(brief, 'utf8')).toBe(beforeBrief)
    expect(await readFile(roadmap, 'utf8')).toBe(beforeRoadmap)
  })

  it('participates in the initializer lock', async () => {
    const sdd = await service('workspace-write')
    await mkdir(join(root!, 'mai-specs/.feature-init.lock'), { recursive: true })
    await expect(sdd.createFeature(createRequest, new AbortController().signal))
      .rejects.toMatchObject({ code: 'sddWorkbench/locked' })
    await rm(join(root!, 'mai-specs/.feature-init.lock'), { recursive: true })
    const retried = await sdd.createFeature(createRequest, new AbortController().signal)
    expect(retried.status).toBe('created')
  })

  it('refuses every write under a read-only deployment without creating mai-specs', async () => {
    const sdd = await service('read-only')
    await expect(sdd.createFeature(createRequest, new AbortController().signal))
      .rejects.toMatchObject({ code: 'sddWorkbench/read-only' })
    await expect(readFile(join(root!, 'mai-specs/ROADMAP.md'))).rejects.toThrow()
  })
})
