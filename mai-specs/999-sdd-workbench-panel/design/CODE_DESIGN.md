# 代码设计附录：SDD 工作台

[返回技术方案](TECH_DESIGN.md)

> 本附录为设计示意，不是已实现代码。所有片段用于评审模块职责、关键类型、状态转换与正确性分支；未执行的验证不在本文件中声称通过。

## 1. 类型与错误码（`src/types.ts`）

```ts
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace/types'
import type { FileSystem, FsTarget, FsVersion, FsWriteIntent } from '@deepseek-ai/dsh-fs'
import type { SandboxExecutionPolicy } from '@deepseek-ai/dsh-sandbox'

export const PHASES = ['draft', 'ready', 'dev', 'review', 'done'] as const
export const MAX_BRIEF_BYTES = 256 * 1024
export const MAX_ROADMAP_BYTES = 4 * 1024 * 1024
export const MAX_DOCUMENT_BYTES = 1024 * 1024
export const MAX_FEATURES = 1000
export type Phase = typeof PHASES[number]
export type RoadmapSection = 'planned' | 'active' | 'done' | 'unlisted'
export type ArtifactId = 'prd' | 'design' | 'test-plan' | 'design-review' | 'code-review'

/** One artifact registered by mai-specs/FEATURE_LAYOUT.json or the default layout. */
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

/** One feature row: BRIEF is the source of truth for metadata; ROADMAP supplies the section. */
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
  readonly layout: readonly ArtifactSpec[]
  readonly diagnostics: readonly string[]
  readonly features: readonly FeatureRow[]
}

export interface ExpectedVersions {
  readonly briefVersion: string
  readonly roadmapVersion: string
}

export type WriteResult =
  | { readonly status: 'applied'; readonly feature: FeatureRow }
  | { readonly status: 'index-out-of-sync'; readonly feature: FeatureRow; readonly cause: string }
  | { readonly status: 'stale'; readonly file: 'brief' | 'roadmap' }

export type CreateResult =
  | { readonly status: 'created'; readonly feature: FeatureRow }
  | { readonly status: 'conflict'; readonly path: string }
  | { readonly status: 'legacy-numbering' }
  | { readonly status: 'number-space-exhausted' }

export type DocumentResult =
  | { readonly status: 'ok'; readonly path: string; readonly text: string; readonly version: string; readonly bytes: number }
  | { readonly status: 'not-found'; readonly path: string }
  | { readonly status: 'too-large'; readonly path: string; readonly bytes: number; readonly limit: number }

export interface CreateFeatureRequest {
  readonly workspaceId: WorkspaceId
  readonly title: string
  readonly slug: string
  readonly priority: string
  readonly profile: string
  readonly summary: string
  readonly background?: string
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
```

不变量：

- `phase` 原样保留；`recognized === false` 时 UI 只读，`repairIndex` 拒绝执行。
- 所有写入以 `ExpectedVersions` 为前提；版本不是时间戳，而是 `ctx.fs` 的 `FsVersion`。
- `WriteResult` 表达“部分成功”，因此不抛异常；`RemoteError` 只用于输入、权限与真实 IO 失败。

## 2. BRIEF 解析与行级渲染（`src/host/brief.ts`）

```ts
export interface BriefMeta {
  readonly id: string
  readonly title: string
  readonly phase?: string
  readonly profile?: string
  readonly priority?: string
  readonly summary?: string
  readonly metaLine: Readonly<Record<'phase' | 'profile' | 'priority', number>>
  readonly titleLine?: number
  readonly summaryLines?: readonly number[]
}

const META_HEADER = /^\|\s*项\s*\|\s*值\s*\|\s*$/
const H1 = /^#\s+(\d{3})\s*:\s*(.*)$/
const KV = /^\|\s*([^|]+?)\s*\|\s*(.*?)\s*\|\s*$/

export function parseBrief(text: string): BriefMeta | undefined {
  const doc = splitLines(text) // { lines, eol, finalNewline }
  const h1Index = doc.lines.findIndex(line => H1.test(line))
  if (h1Index < 0) return undefined
  const [, id, title] = H1.exec(doc.lines[h1Index])!

  const header = doc.lines.findIndex(line => META_HEADER.test(line))
  if (header < 0) return undefined
  const metaLine: Partial<Record<'phase' | 'profile' | 'priority', number>> = {}
  for (let i = header + 2; i < doc.lines.length; i++) {
    const row = KV.exec(doc.lines[i])
    if (!row) break // table ended
    const key = row[1].trim()
    if (key === 'Phase') metaLine.phase = i
    if (key === 'Profile') metaLine.profile = i
    if (key === '优先级') metaLine.priority = i
  }

  const summaryStart = doc.lines.findIndex(line => line.trim() === '## 一句话描述')
  const summary = summaryStart < 0 ? undefined : firstParagraph(doc.lines, summaryStart + 1)

  return { id, title: title.trim(), phase: valueAt(doc.lines, metaLine.phase),
    profile: valueAt(doc.lines, metaLine.profile), priority: valueAt(doc.lines, metaLine.priority),
    summary, metaLine: metaLine as never, titleLine: h1Index }
}

/**
 * One-line values (titles, metadata values) never carry line breaks or control
 * characters: fold them to single spaces so one value cannot become two lines.
 */
export function sanitizeInline(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Replace exactly one existing metadata row; a missing row is an error, never an append. */
export function renderMeta(text: string, key: 'Phase' | '优先级', value: string): string {
  const doc = splitLines(text)
  const header = doc.lines.findIndex(line => META_HEADER.test(line))
  if (header < 0) throw new BriefFormatError('missing metadata table')
  const index = doc.lines.findIndex((line, i) => i > header && new RegExp(`^\\|\\s*${key}\\s*\\|`).test(line))
  if (index < 0) throw new BriefFormatError(`missing metadata row: ${key}`)
  if (!KV.test(doc.lines[index])) throw new BriefFormatError('malformed metadata row')
  doc.lines[index] = `| ${key} | ${sanitizeInline(value)} |`
  return joinLines(doc)
}

/** Title edits never touch the directory or slug; line breaks are folded, not written. */
export function renderTitle(text: string, title: string): string {
  const clean = sanitizeInline(title)
  if (clean === '') throw new BriefFormatError('empty title')
  const doc = splitLines(text)
  const index = doc.lines.findIndex(line => H1.test(line))
  if (index < 0) throw new BriefFormatError('missing H1')
  doc.lines[index] = `# ${H1.exec(doc.lines[index])![1]}: ${clean}`
  return joinLines(doc)
}
```

审查重点：

- `renderMeta` 只改目标行，保留列宽与批注；不会重建整张表。
- 任何结构缺失都抛 `BriefFormatError`，由调用方映射为 `invalid-input` 或 `problem`，不写文件。
- `sanitizeInline` 是标题与元数据值的唯一入口：CR/LF 合并为空格，不能把 H1 或表格行拆成两行；空标题在写入前拒绝（评审 P1-4）。
- `splitLines/joinLines` 保存 `eol` 与 `finalNewline`，CRLF 文件写回后仍是 CRLF。

## 3. ROADMAP 解析、移动与渲染（`src/host/roadmap.ts`）

```ts
export interface RoadmapRow {
  readonly id: string
  readonly slug: string
  readonly title: string
  readonly profile: string
  readonly priority: string
  readonly summary: string
  readonly line: number
  readonly section: RoadmapSection
}

export interface RoadmapSectionTable {
  readonly kind: RoadmapSection
  readonly headingLine: number
  readonly headerLine: number
  readonly columns: 4 | 5
  readonly columnIndex: Readonly<Record<'id' | 'title' | 'profile' | 'priority' | 'summary', number>>
  readonly rowLines: readonly number[]
  readonly endLine: number
}

export interface RoadmapDoc {
  readonly lines: string[]
  readonly eol: '\n' | '\r\n'
  readonly finalNewline: boolean
  readonly sections: readonly RoadmapSectionTable[]
  readonly rows: readonly RoadmapRow[]
}

const SECTION_OF_HEADING: Readonly<Record<string, RoadmapSection>> = {
  '规划中': 'planned', '进行中': 'active', '已完成': 'done',
}

export function parseRoadmap(text: string): RoadmapDoc { /* line scan; header cells decide column indexes */ }

/**
 * Move one row to a target section and rewrite it in that section's column shape.
 * Throws when the id is absent, duplicated, or the target heading is unmanaged.
 */
export function moveRow(doc: RoadmapDoc, id: string, target: RoadmapSection, patch: Partial<RoadmapRow>): RoadmapDoc {
  const matches = doc.rows.filter(row => row.id === id)
  if (matches.length !== 1) throw new RoadmapFormatError(`expected one row for ${id}, found ${matches.length}`)
  const source = matches[0]
  const row = { ...source, ...patch, section: target }
  const targetTable = doc.sections.find(section => section.kind === target)
  const lines = [...doc.lines]
  lines.splice(source.line, 1) // remove first; insertion indexes below adjust for it
  const rendered = renderRow(row, targetTable?.columns ?? 5)

  if (targetTable === undefined) {
    lines.push('', headingOf(target), '', headerOf(5), separatorOf(5), rendered)
    return { ...doc, lines }
  }
  const base = targetTable.rowLines.length === 0
    ? targetTable.headerLine + 2
    : targetTable.rowLines[targetTable.rowLines.length - 1] + 1
  const insertAt = base > source.line ? base - 1 : base
  lines.splice(insertAt, 0, rendered)
  return { ...doc, lines }
}

/** Serialize with the source's EOL and final-newline state. */
export function renderRoadmap(doc: RoadmapDoc): string {
  return doc.lines.join(doc.eol) + (doc.finalNewline ? doc.eol : '')
}

/** Cell escape matches the initializer's table(): backslash, pipe, then line breaks to <br>. */
function escapeCell(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/\r?\n/g, '<br>')
}

/** Link text additionally escapes brackets so a title cannot close the Markdown link. */
function escapeLinkText(value: string): string {
  return escapeCell(value).replaceAll('[', '\\[').replaceAll(']', '\\]')
}

/** 5 columns when the target table has a 规格 column; 4 columns keep the contract's prefix. */
export function renderRow(row: RoadmapRow, columns: 4 | 5): string {
  const link = `[${escapeLinkText(row.title)}](${row.id}-${row.slug}/BRIEF.md)`
  return columns === 5
    ? `| ${row.id} | ${link} | ${escapeCell(row.profile)} | ${escapeCell(row.priority)} | ${escapeCell(row.summary)} |`
    : `| ${row.id} | ${link} | ${escapeCell(row.priority)} | 规格：${escapeCell(row.profile)}；${escapeCell(row.summary)} |`
}
```

`parseRoadmap` 的写入前置校验：受管分区的表头必须严格等于 `需求,标题,规格,优先级,说明` 或 `需求,标题,优先级,说明`，分隔行必须与列数匹配；重复 id、同一 id 出现在多个分区、受管分区内出现第二张表，均抛 `RoadmapFormatError`。读入用于展示时可以降级，写回前必须通过这些校验。

审查重点：

- 列位置由表头文字决定，不硬编码 5 列；4/5 列混排的分区各自保持原形态。
- 删除行与插入行分别执行，但最终基于同一份行数组一次性写回；不会产生两次磁盘写入。
- 标题与说明中的 `\`、`|` 必须转义，换行折叠为 `<br>`；链接文字额外转义 `[`/`]`（与初始化脚本的 `table()` 一致，评审 P1-4）。
- 目标分区缺失时按契约新建五列表；已有分区不因本次移动被整体改造。
- 重复 id、未知分区、缺失/错误表头、多张表均拒绝写入。

## 4. 编号与新建（`src/host/numbering.ts`、`src/host/operations.ts`）

```ts
export interface UsedNumbers {
  readonly used: ReadonlySet<number>
  readonly legacy: boolean
}

export function scanUsedNumbers(featureDirs: readonly string[], roadmapText: string): UsedNumbers {
  const used = new Set<number>()
  let legacy = /\bFeature-\d+\b/.test(roadmapText) // parity with the initializer's ROADMAP check
  for (const name of featureDirs) {
    if (/^Feature-\d+/.test(name)) legacy = true
    const match = /^(\d{3})-(.+)$/.exec(name)
    if (match) used.add(Number(match[1]))
  }
  for (const line of roadmapText.split(/\r?\n/)) {
    const id = /^\s*\|\s*(\d{3})\s*\|/.exec(line)
    if (id) used.add(Number(id[1]))
    for (const link of line.matchAll(/(?:^|[(/])(\d{3})-([^/\s()]+)\/BRIEF\.md\b/g)) used.add(Number(link[1]))
  }
  return { used, legacy }
}

export function nextFeatureId(used: ReadonlySet<number>): string | undefined {
  if (used.size >= 1000) return undefined
  const lowest = used.size === 0 ? 1000 : Math.min(...used)
  let next = (lowest + 999) % 1000
  while (used.has(next)) next = (next + 999) % 1000
  return String(next).padStart(3, '0')
}
```

```ts
import { mkdir, rmdir, stat } from 'node:fs/promises'

const INIT_LOCK = '.feature-init.lock'

/**
 * The same directory lock `my-create-feature` uses. The panel participates by
 * creating and removing it with local node:fs (D8 limits the feature to local
 * Workspaces); an existing lock is a recoverable refusal, never auto-removed.
 */
async function withInitLock<T>(
  warn: (message: string) => void, paths: WorkspacePaths, allowCreate: boolean, signal: AbortSignal, fn: () => Promise<T>,
): Promise<T> {
  signal.throwIfAborted()
  // Refuse before creating any directory or lock: a read-only deployment must
  // not leave an empty mai-specs behind (review P1-5).
  if (paths.deploymentReadOnly) {
    throw new RemoteError('sddWorkbench/read-only', 'The deployment is read-only', { path: paths.rootPath })
  }
  if (allowCreate) {
    await mkdir(paths.specsPath, { recursive: true })
  } else if (await stat(paths.specsPath).catch(() => null) === null) {
    throw notFound('mai-specs') // non-create writes never synthesize the directory
  }
  const lockPath = join(paths.specsPath, INIT_LOCK)
  try {
    await mkdir(lockPath) // non-recursive on purpose: EEXIST is the contention signal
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
      // The operation already settled; a failed release leaves the lock for the
      // user to inspect, matching the initializer's rule.
      warn(`sdd-workbench: failed to release ${lockPath}: ${String(error)}`)
    }
  }
}

async function createFeature(fs: FileSystem, paths: WorkspacePaths, request: CreateFeatureRequest, signal: AbortSignal): Promise<CreateResult> {
  return queue.run(request.workspaceId, () => withInitLock(warn, paths, true, signal, async () => {
    const roadmap = await readGuardedFile(fs, paths.roadmap, MAX_ROADMAP_BYTES, signal)
    const dirs = await listFeatureDirectories(fs, paths.specs, signal)
    const scanned = scanUsedNumbers(dirs, roadmap?.text ?? '')
    if (scanned.legacy) return { status: 'legacy-numbering' }
    const id = nextFeatureId(scanned.used)
    if (id === undefined) return { status: 'number-space-exhausted' }
    return tryCreate(fs, id, request, paths, roadmap, signal)
  }))
}

/** A missing mai-specs is an empty list, not an error (AC-15). */
async function listFeatureDirectories(fs: FileSystem, target: FsTarget, signal: AbortSignal): Promise<string[]> {
  try {
    return (await fs.listDir(target, signal))
      .filter(entry => entry.type === 'directory' && /^\d{3}-/.test(entry.name))
      .map(entry => entry.name)
  } catch (error) {
    if (isFsCode(error, 'FS_NOT_FOUND')) return []
    throw error
  }
}

/**
 * The base composition mounts fs-sandbox. An explicit policy keeps writes inside the
 * target Workspace instead of the deployment's agentless fallback root (process.cwd()).
 * A deployment-level read-only mode is authoritative and refuses every write.
 */
function writePolicy(paths: WorkspacePaths): SandboxExecutionPolicy {
  if (paths.deploymentReadOnly) {
    throw new RemoteError('sddWorkbench/read-only', 'The deployment is read-only', { path: paths.rootPath })
  }
  return { mode: 'workspace-write', workspaceRoot: paths.rootPath }
}

async function writeNew(fs: FileSystem, paths: WorkspacePaths, path: string, text: string, signal: AbortSignal): Promise<FsVersion> {
  const target = await fs.resolve(path, { signal })
  return (await fs.writeText(target, text, { kind: 'createIfAbsent' }, signal, writePolicy(paths))).version
}

async function writeExisting(fs: FileSystem, paths: WorkspacePaths, file: ResolvedFile, text: string, signal: AbortSignal): Promise<FsVersion> {
  return (await fs.writeText(file.target, text, { kind: 'replaceIfVersion', version: file.version }, signal, writePolicy(paths))).version
}

async function tryCreate(fs: FileSystem, id, request, paths, roadmap: ResolvedFile | null, signal): Promise<CreateResult> {
  const dir = join(paths.specsPath, `${id}-${request.slug}`)
  const briefPath = join(dir, 'BRIEF.md')
  const indexPath = join(dir, 'context', '_INDEX.md')
  let briefVersion: FsVersion | undefined
  let indexPathWritten = false
  try {
    briefVersion = await writeNew(fs, paths, briefPath, renderBriefTemplate(id, request), signal)
    await writeNew(fs, paths, indexPath, renderIndexTemplate(id), signal)
    indexPathWritten = true
    // A new row is appended, not moved: moveRow requires an existing row and is
    // the write-side guard for phase/repair edits (AC-07).
    const nextRoadmap = renderRoadmap(appendRow(parseRoadmap(roadmap?.text ?? DEFAULT_ROADMAP), 'planned', {
      id, slug: request.slug, title: request.title, profile: request.profile,
      priority: request.priority, summary: request.summary, line: 0, section: 'planned',
    }))
    if (roadmap === null) await writeNew(fs, paths, paths.roadmap, nextRoadmap, signal)
    else await writeExisting(fs, paths, roadmap, nextRoadmap, signal)
    return { status: 'created', feature: await readRow(fs, dir) }
  } catch (error) {
    // AC-07: the target was created after the number was chosen. Refuse rather than
    // silently picking another number or overwriting the foreign directory.
    if (isFsCode(error, 'FS_NOT_OBSERVED')) return { status: 'conflict', path: dir }
    // Roll back what this attempt wrote. An empty directory may remain (no rmdir in ctx.fs).
    const leftover = await rollback(fs, paths, briefPath, briefVersion, indexPath, indexPathWritten, signal)
    throw mapError(error, { featureId: id, path: dir, leftoverPath: leftover })
  }
}
```

审查重点：

- `warn` 与 `queue` 由 `SddWorkbenchController` 注入（`ctx.logger.warn` 的绑定与按 workspace 的队列），`withInitLock` 不持有全局 context。
- 编号规则与 `my-create-feature` 脚本逐项一致：目录、ROADMAP 单元格、BRIEF 链接都计入占用。
- 编号分配在扫描阶段跳过已占用编号（BR-02）；选定目标后被并发创建时，`createIfAbsent` 返回 `FS_NOT_OBSERVED`，直接返回 `conflict`（AC-07），不重试、不改号、不覆盖。
- ROADMAP 是最后写的索引；前两步失败时回滚已写文件。
- 空目录残留不会成为列表项（扫描只认可读 `BRIEF.md`），但会计入编号；错误 details 带 `leftoverPath`。
- `renderBriefTemplate` 对标题与元数据值调用 `sanitizeInline`；摘要与背景保留段落结构但清除 NUL/控制字符；ROADMAP 行由 `renderRow` 转义（评审 P1-4）。
- `rollback` 用同一 `writePolicy(paths)` 调 `deleteFile`，先删 `_INDEX.md` 再删 `BRIEF.md`；任一步失败都保留已删除结果并返回残留路径，不抛出覆盖原始错误的异常。

## 5. 阶段、元数据与索引修复（`src/host/operations.ts`）

```ts
interface ResolvedFile {
  readonly target: FsTarget
  readonly version: FsVersion
  readonly text: string
}

async function readGuardedFile(
  fs: FileSystem, path: string, maxBytes: number, signal: AbortSignal,
): Promise<ResolvedFile | null> {
  const info = await fs.lstat(path, undefined, signal)
  if (info === undefined) return null
  if (info.type === 'symlink') throw new RemoteError('sddWorkbench/io', `Refusing symlink: ${path}`, { code: 'SYMLINK', path })
  if (info.type !== 'file') throw new RemoteError('sddWorkbench/io', `Not a regular file: ${path}`, { code: 'NOT_FILE', path })
  const target = await fs.resolve(path, { signal })
  const stat = await fs.stat(target, signal)
  if (stat === undefined) return null
  if (stat.size !== undefined && stat.size > maxBytes) {
    throw new RemoteError('sddWorkbench/too-large', `File exceeds ${maxBytes} bytes: ${path}`, { path, bytes: stat.size, limit: maxBytes })
  }
  const text = await fs.readText(target, signal)
  return { target, version: stat.version, text }
}

async function writeTextGuarded(fs: FileSystem, paths: WorkspacePaths, file: ResolvedFile | null, target: FsTarget, text: string, signal: AbortSignal): Promise<FsVersion> {
  const expected: FsWriteIntent = file === null
    ? { kind: 'createIfAbsent' }
    : { kind: 'replaceIfVersion', version: file.version }
  return (await fs.writeText(target, text, expected, signal, writePolicy(paths))).version
}

export async function setPhase(fs: FileSystem, paths: WorkspacePaths, request: PhaseRequest, signal: AbortSignal): Promise<WriteResult> {
  return queue.run(request.workspaceId, () => withInitLock(warn, paths, false, signal, async () => {
    const featurePaths = await resolveFeaturePaths(fs, paths, request.featureId, signal)
    const brief = await readGuardedFile(fs, featurePaths.brief, MAX_BRIEF_BYTES, signal)
    const roadmap = await readGuardedFile(fs, paths.roadmap, MAX_ROADMAP_BYTES, signal)
    if (brief === null || roadmap === null) throw notFound(request.featureId)
    if (brief.version !== request.expected.briefVersion) return { status: 'stale', file: 'brief' }
    if (roadmap.version !== request.expected.roadmapVersion) return { status: 'stale', file: 'roadmap' }

    const nextBrief = renderMeta(brief.text, 'Phase', request.phase)
    const nextRoadmap = renderRoadmap(moveRow(parseRoadmap(roadmap.text), request.featureId, sectionOf(request.phase)))
    await writeTextGuarded(fs, paths, brief, featurePaths.briefTarget, nextBrief, signal)
    try {
      await writeTextGuarded(fs, paths, roadmap, paths.roadmapTarget, nextRoadmap, signal)
    } catch (error) {
      return { status: 'index-out-of-sync', feature: await rebuildRow(fs, paths, request.featureId, signal), cause: fsCode(error) }
    }
    return { status: 'applied', feature: await rebuildRow(fs, paths, request.featureId, signal) }
  }))
}

/**
 * Title, priority, and ROADMAP summary. Profile is read-only.
 * Both files are written even when one side's text is unchanged, so the
 * stale/index-out-of-sync semantics stay the same for every edit.
 * Skipping the unchanged BRIEF write is deliberately deferred (review P2-8).
 */
export async function updateMeta(fs: FileSystem, paths: WorkspacePaths, request: MetaRequest, signal: AbortSignal): Promise<WriteResult> {
  return queue.run(request.workspaceId, () => withInitLock(warn, paths, false, signal, async () => {
    const featurePaths = await resolveFeaturePaths(fs, paths, request.featureId, signal)
    const brief = await readGuardedFile(fs, featurePaths.brief, MAX_BRIEF_BYTES, signal)
    const roadmap = await readGuardedFile(fs, paths.roadmap, MAX_ROADMAP_BYTES, signal)
    if (brief === null || roadmap === null) throw notFound(request.featureId)
    if (brief.version !== request.expected.briefVersion) return { status: 'stale', file: 'brief' }
    if (roadmap.version !== request.expected.roadmapVersion) return { status: 'stale', file: 'roadmap' }

    let nextBrief = brief.text
    if (request.title !== undefined) nextBrief = renderTitle(nextBrief, request.title)
    if (request.priority !== undefined) nextBrief = renderMeta(nextBrief, '优先级', request.priority)
    const meta = parseBrief(nextBrief)
    if (meta === undefined) throw new RemoteError('sddWorkbench/invalid-input', 'Malformed BRIEF', { field: 'brief' })

    // AC-16: an unknown Phase does not block title/priority/summary edits. Keep the
    // ROADMAP row in its current section; a row absent from ROADMAP stays unlisted.
    const doc = parseRoadmap(roadmap.text)
    const current = doc.rows.find(row => row.id === request.featureId)
    const target = current === undefined
      ? undefined
      : (meta.phase !== undefined && isPhase(meta.phase) ? sectionOf(meta.phase) : current.section)

    await writeTextGuarded(fs, paths, brief, featurePaths.briefTarget, nextBrief, signal)
    if (target === undefined) {
      return { status: 'applied', feature: await rebuildRow(fs, paths, request.featureId, signal) }
    }
    const nextRoadmap = renderRoadmap(moveRow(doc, request.featureId, target, {
      title: meta.title, profile: meta.profile ?? 'standard', priority: meta.priority ?? 'P1',
      ...(request.summary === undefined ? {} : { summary: request.summary }),
    }))
    try {
      await writeTextGuarded(fs, paths, roadmap, paths.roadmapTarget, nextRoadmap, signal)
    } catch (error) {
      return { status: 'index-out-of-sync', feature: await rebuildRow(fs, paths, request.featureId, signal), cause: fsCode(error) }
    }
    return { status: 'applied', feature: await rebuildRow(fs, paths, request.featureId, signal) }
  }))
}

/** Re-sync the ROADMAP row from BRIEF; idempotent and writes only ROADMAP. */
export async function repairIndex(fs: FileSystem, paths: WorkspacePaths, request: RepairRequest, signal: AbortSignal): Promise<WriteResult> {
  return queue.run(request.workspaceId, () => withInitLock(warn, paths, false, signal, async () => {
    const featurePaths = await resolveFeaturePaths(fs, paths, request.featureId, signal)
    const brief = await readGuardedFile(fs, featurePaths.brief, MAX_BRIEF_BYTES, signal)
    if (brief === null) throw notFound(request.featureId)
    const meta = parseBrief(brief.text)
    if (!meta?.phase || !isPhase(meta.phase)) throw new RemoteError('sddWorkbench/invalid-input', 'Unknown phase', { field: 'phase' })
    const roadmap = await readGuardedFile(fs, paths.roadmap, MAX_ROADMAP_BYTES, signal)
    if (roadmap === null) throw notFound('ROADMAP.md')
    if (roadmap.version !== request.roadmapVersion) return { status: 'stale', file: 'roadmap' }
    const next = renderRoadmap(moveRow(parseRoadmap(roadmap.text), request.featureId, sectionOf(meta.phase), {
      title: meta.title, profile: meta.profile ?? 'standard', priority: meta.priority ?? 'P1',
    }))
    await writeTextGuarded(fs, paths, roadmap, paths.roadmapTarget, next, signal)
    return { status: 'applied', feature: await rebuildRow(fs, paths, request.featureId, signal) }
  }))
}
```

审查重点：

- 先做客户端版本比对只是快速失败；真正的一致性由 `writeText(..., replaceIfVersion)` 保证。
- BRIEF 写成功、ROADMAP 失败时返回部分结果，不抛异常；客户端据此显示 C-19。
- `repairIndex` 只写 ROADMAP，不覆盖 BRIEF，因此外部对 BRIEF 的最新修改会被保留。
- 阶段值未知时拒绝修复；UI 同时隐藏修复入口。
- `updateMeta` 在 Phase 未知时仍写 BRIEF 并保留 ROADMAP 当前分区（AC-16）；行不在 ROADMAP 时只写 BRIEF，Feature 保持 `unlisted`（`CODE_DESIGN` 复评 Q-02 的决定）。

## 6. 监听与快照（`src/host/watcher.ts`）

```ts
export class WorkspaceWatcher {
  private readonly listeners = new Set<(frame: FeatureListFrame) => void>()
  private readonly closes = new Map<string, () => Promise<void>>()
  private readonly lifetime = new AbortController()
  private latest?: FeatureListFrame
  private revision = 0
  private timer?: NodeJS.Timeout
  private poll?: NodeJS.Timeout
  private degraded = false
  private closed = false

  constructor(private readonly build: (signal: AbortSignal) => Promise<FeatureListFrame>) {}

  subscribe(listener: (frame: FeatureListFrame) => void): () => void {
    if (this.closed) return () => {}
    this.listeners.add(listener)
    if (this.latest !== undefined) listener(this.latest)
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0) void this.close()
    }
  }

  async start(): Promise<void> {
    this.latest = await this.build(this.lifetime.signal)
    try {
      await this.attachAll(this.latest)
    } catch {
      this.degraded = true
      for (const close of this.closes.values()) await close()
      this.closes.clear()
      this.poll = setInterval(() => void this.rebuild(), POLL_INTERVAL_MS)
    }
    this.publish(this.latest)
  }

  private schedule(): void {
    if (this.closed) return
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.rebuild(), WATCH_DEBOUNCE_MS)
  }

  private async rebuild(): Promise<void> {
    if (this.closed) return
    const next = await this.build(this.lifetime.signal)
    const frame = { ...next, revision: ++this.revision, degraded: this.degraded }
    if (this.latest !== undefined && fingerprint(frame) === fingerprint(this.latest)) return
    this.latest = frame
    await this.reconcileWatches(frame)
    this.publish(frame)
  }

  /** Attach watchers for new feature directories, close watchers for removed ones. */
  private async reconcileWatches(frame: FeatureListFrame): Promise<void> { /* keyed by directory path */ }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.lifetime.abort()
    if (this.timer !== undefined) clearTimeout(this.timer)
    if (this.poll !== undefined) clearInterval(this.poll)
    for (const close of this.closes.values()) await close()
    this.closes.clear()
    this.listeners.clear()
  }
}
```

`attachAll` 与 `reconcileWatches` 由 `WatcherHub` 注入的闭包实现（闭包持有 `fs`、`paths` 与每个目录的关闭函数），本处省略的是外围样板而非待审逻辑；需要 Review 的部分是引用计数、`closed` 幂等、失败时先关闭已附加的 watcher 再轮询，以及 `reconcile` 以目录路径为键增删。`attachAll` 在 `mai-specs` 缺失时仍对 `paths.specs` 调用 `fs.watch`：`fs` 契约允许观察缺失路径的创建，因此空状态出现第一个 Feature 时能自动刷新（评审 P1-2）。

快照构建（`snapshot.ts`）关键点：

```ts
import { access, constants } from 'node:fs/promises'

/** Bounded concurrency keeps 1000 features from opening 1000 reads at once. */
async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++
      if (index >= items.length) return
      results[index] = await fn(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

async function buildFrame(fs: FileSystem, paths: WorkspacePaths, signal: AbortSignal): Promise<FeatureListFrame> {
  const diagnostics: string[] = []
  let roadmapFile: ResolvedFile | null = null
  try {
    roadmapFile = await readGuardedFile(fs, paths.roadmap, MAX_ROADMAP_BYTES, signal)
  } catch (error) {
    if (!isRemoteCode(error, 'sddWorkbench/too-large')) throw error // oversize index degrades, not fails
    diagnostics.push(`ROADMAP too large: ${messageOf(error)}`)
  }
  let roadmap: RoadmapDoc | undefined
  if (roadmapFile !== null) {
    try {
      roadmap = parseRoadmap(roadmapFile.text)
    } catch (error) {
      diagnostics.push(`ROADMAP unreadable: ${messageOf(error)}`) // all rows fall back to 'unlisted'
    }
  }
  const layout = await readLayout(fs, paths.layout, signal) // invalid JSON -> defaults + diagnostic

  let entries: FsDirEntry[] = []
  try {
    entries = await fs.listDir(paths.specs, signal)
  } catch (error) {
    if (!isFsCode(error, 'FS_NOT_FOUND')) throw error
    // No mai-specs yet is a normal empty state; the watcher observes its creation.
  }
  const dirs = entries.filter(entry => entry.type === 'directory' && /^\d{3}-/.test(entry.name))
  const rows = await mapLimit(dirs.slice(0, MAX_FEATURES), 16, async entry => {
    try {
      return await readFeatureRow(fs, entry, paths, roadmap, layout, signal)
    } catch (error) {
      return unreadableRow(entry, error) // never reject the whole list
    }
  })
  return { revision: 0, workspaceId: paths.workspaceId,
    readOnly: paths.deploymentReadOnly || !(await writableHint(paths)),
    degraded: false, layout: layout.specs, diagnostics: [...layout.diagnostics, ...diagnostics], features: rows }
}

/** Local-only advisory probe; the Host write path remains the authority (R7). */
async function writableHint(paths: WorkspacePaths): Promise<boolean> {
  try {
    await access(paths.rootPath, constants.W_OK)
    return true
  } catch {
    return false
  }
}

function isRemoteCode(error: unknown, code: string): boolean {
  return error instanceof RemoteError && error.code === code
}
```

审查重点：

- 单个 BRIEF 失败只影响一行；ROADMAP 不存在或解析失败时所有行仍可展示（分区退化为 `unlisted`），并把原因写入 `diagnostics`（评审 P1-2、P2-1）。
- `mai-specs` 不存在是正常空帧，不是错误；`attachAll` 对它按“观察创建”挂载（评审 P1-2）。
- ROADMAP 只解析一次，作为 `RoadmapDoc` 传给每行，避免 O(N) 次重复解析（评审 P2-2）。
- `mapLimit` 把并发限制为 16，兼顾 NFR-01 与 FD 峰值（评审 P2-4）。
- `subscribe` 在已有快照时立即回放，避免 React 首帧空白。
- `reconcileWatches` 必须在 `latest` 更新后执行，新增目录才能在下一轮被监听。
- 引用计数由 `WatcherHub` 管理：`acquire` 启动，`release` 到 0 时 `close()`。

## 7. Remote 服务（`src/host/service.ts`）

```ts
export class SddWorkbenchController extends TypertRemoteService {
  static inject = ['typert', 'workspaceRegistry', 'fs']

  constructor(ctx: Context) {
    super(ctx, 'sddWorkbench', { namespace: 'sddWorkbench' })
  }

  @Remote({ mode: 'stream' })
  async *follow(workspaceId: WorkspaceId, signal: AbortSignal): AsyncIterable<FeatureListFrame> {
    const paths = await this.pathsOf(workspaceId)
    yield* this.hubs.frames(paths, signal)
  }

  @Remote
  async readDocument(request: ReadDocumentRequest, signal: AbortSignal): Promise<DocumentResult> {
    const paths = await this.pathsOf(request.workspaceId)
    return readDocument(this.ctx.fs, paths, request, signal)
  }

  @Remote
  async createFeature(request: CreateFeatureRequest, signal: AbortSignal): Promise<CreateResult> {
    validateCreate(request)
    const paths = await this.pathsOf(request.workspaceId)
    return createFeature(this.ctx.fs, paths, request, signal)
  }

  @Remote
  async setPhase(request: PhaseRequest, signal: AbortSignal): Promise<WriteResult> {
    requirePhase(request.phase)
    const paths = await this.pathsOf(request.workspaceId)
    return setPhase(this.ctx.fs, paths, request, signal)
  }

  @Remote
  async updateMeta(request: MetaRequest, signal: AbortSignal): Promise<WriteResult> {
    validateMeta(request)
    const paths = await this.pathsOf(request.workspaceId)
    return updateMeta(this.ctx.fs, paths, request, signal)
  }

  @Remote
  async repairIndex(request: RepairRequest, signal: AbortSignal): Promise<WriteResult> {
    const paths = await this.pathsOf(request.workspaceId)
    return repairIndex(this.ctx.fs, paths, request, signal)
  }

  private async pathsOf(workspaceId: WorkspaceId): Promise<WorkspacePaths> {
    const workspace = this.ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new RemoteError('sddWorkbench/not-found', 'Workspace not found', {})
    const specsPath = join(workspace.path, 'mai-specs')
    const root = await this.ctx.fs.resolve(workspace.path, {})
    const specs = await this.ctx.fs.resolve(specsPath, {})
    if (!this.ctx.fs.contains(root, specs)) throw new RemoteError('sddWorkbench/invalid-input', 'Path escapes workspace', { field: 'workspaceId' })
    return { workspaceId, rootPath: workspace.path, root, specsPath, specs,
      deploymentReadOnly: this.ctx.get('sandboxPolicy')?.defaultMode === 'read-only',
      layout: join(specsPath, 'FEATURE_LAYOUT.json'), roadmap: join(specsPath, 'ROADMAP.md'),
      roadmapTarget: await this.ctx.fs.resolve(join(specsPath, 'ROADMAP.md'), {}) }
  }
}

/** Artifact id -> path -> containment -> size bound -> read. */
async function readDocument(fs: FileSystem, paths: WorkspacePaths, request: ReadDocumentRequest, signal: AbortSignal): Promise<DocumentResult> {
  const layout = await readLayout(fs, paths.layout, signal)
  const spec = layout.specs.find(item => item.id === request.artifactId)
  if (spec === undefined) throw new RemoteError('sddWorkbench/invalid-input', 'Unknown artifact', { field: 'artifactId' })
  const feature = await resolveFeaturePaths(fs, paths, request.featureId, signal)
  const file = join(feature.dir, spec.path)
  const target = await fs.resolve(file, { signal })
  if (!fs.contains(feature.dirTarget, target)) {
    throw new RemoteError('sddWorkbench/invalid-input', 'Artifact escapes feature', { field: 'artifactId' })
  }
  const info = await fs.stat(target, signal)
  if (info === undefined) return { status: 'not-found', path: file }
  if (info.size !== undefined && info.size > MAX_DOCUMENT_BYTES) {
    return { status: 'too-large', path: file, bytes: info.size, limit: MAX_DOCUMENT_BYTES }
  }
  const text = await fs.readText(target, signal)
  return { status: 'ok', path: file, text, version: info.version, bytes: info.size ?? Buffer.byteLength(text) }
}
```

审查重点：

- 每个端点都从 `workspaceId` 解析路径；不接受客户端传路径。
- 所有路径在解析后用 `fs.contains(root, target)` 校验；Feature 目录与文件再经 `lstat` 拒绝符号链接。
- `follow` 的资源就是 `workspaceId`，Gateway 已按 `workspace` 资源检查权限；本包不注册策略，非 owner 默认拒绝。
- `readDocument` 的 artifact 由服务端布局映射，客户端只发 id，不能指定任意文件。

## 8. 客户端注册、Store 与冲突处理

```ts
// src/client/index.ts
export const inject = ['slots', 'locale', 'remote', 'remote.sddWorkbench', 'layout', 'uiSession', 'uiWorkspace']

export function apply(ctx: Context): void {
  const store = createWorkbenchStore(ctx)
  ctx.effect(function* () {
    yield ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist', id: PANEL_ID, order: 15, locale: NS, label: () => t('panel'),
    }, WorkbenchIcon))
    yield ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main', key: PANEL_ID, locale: NS, store,
      inject: () => ({ hooks: { mainSession: ctx.uiSession.adapter.current } }),
    }, WorkbenchPage))
  }, 'sdd-workbench: slots')
}
```

```ts
// src/client/store.ts
export interface WorkbenchState {
  readonly workspaceId?: WorkspaceId
  readonly frame?: FeatureListFrame
  readonly selectedId?: string
  readonly query: string
  readonly phaseFilter?: Phase
  readonly status: 'idle' | 'loading' | 'ready' | 'error'
  readonly error?: string
  readonly document?: DocumentResult
  readonly create: CreateDraft
  readonly conflict?: 'stale' | 'index-out-of-sync' | 'locked'
}

export class WorkbenchStore {
  /** Rebuild the stream when the explicit selection or workspace list default changes. */
  selectWorkspace(workspaceId: WorkspaceId | undefined): void { /* abort old stream, clear detail, open new */ }

  /** Manual refresh and panel focus close the old stream and open a new baseline. */
  refresh(): void { /* abort current follow, reopen for the same workspace, keep selection/scroll */ }

  private fail(error: unknown): void {
    // Stream or transport failure: show C-15 with the reason and a Retry action.
    // No automatic reconnect loop; the next user action calls refresh().
    this.set({ status: 'error', error: messageOf(error) })
  }

  async savePhase(phase: Phase): Promise<void> {
    const feature = this.selected()
    if (feature === undefined) return
    try {
      const result = await this.ctx.remote.sddWorkbench.setPhase({
        workspaceId: this.state.workspaceId!, featureId: feature.id, phase,
        expected: { briefVersion: feature.briefVersion, roadmapVersion: feature.roadmapVersion! },
      })
      if (result.status === 'stale') {
        this.set({ conflict: 'stale' }) // keep drafts; show C-18
        return
      }
      if (result.status === 'index-out-of-sync') {
        this.set({ conflict: 'index-out-of-sync' }) // show C-19; retry calls repairIndex
        return
      }
      this.replaceFeature(result.feature)
    } catch (error) {
      if (isLocked(error)) this.set({ conflict: 'locked' }) // C-23; Retry re-sends the same request
      else this.fail(error)
    }
  }

  async retryRepair(): Promise<void> {
    const feature = this.selected()
    if (feature?.roadmapVersion === undefined) return
    try {
      const result = await this.ctx.remote.sddWorkbench.repairIndex({
        workspaceId: this.state.workspaceId!, featureId: feature.id, roadmapVersion: feature.roadmapVersion,
      })
      if (result.status === 'applied') this.replaceFeature(result.feature)
      else this.set({ conflict: 'stale' })
    } catch (error) {
      if (isLocked(error)) this.set({ conflict: 'locked' })
      else this.fail(error)
    }
  }
}
```

```ts
// src/client/useMainSession.ts
/**
 * Public read of the main Session identity. StandardSourceBinding.key is the
 * SessionId for a Session-scoped binding; it is NOT a `sessionId` field.
 */
export function useMainSessionId(observable: HostObservable<StandardSourceBinding>): SessionId | undefined {
  return useSyncExternalStore(observable.subscribe, () => observable.getSnapshot().key as SessionId | undefined)
}

// Default workspace resolution (order is the PRD assumption recorded in TECH_DESIGN D2):
// explicit selection -> workspace containing the main Session -> first listed workspace.
```

审查重点：

- Store 不缓存增量；每帧完整替换，避免文件被删后残留行。
- 冲突只改 `conflict` 状态，不重置草稿；`readOnly` 只控制按钮，不作为安全边界。
- `useMainSession` 读取 `StandardSourceBinding.key`（评审 P1-1）；若评审仍不接受 `ctx.uiSession.adapter.current`，删除该 Hook 并退化为“列表首项 + 手动选择”，PRD 的 Q-01 需同步更新。
- 流失败进入 C-15 错误态且不自动重连；手动刷新与面板聚焦调用 `refresh()` 重开基线，补齐深层目录新增的产物（评审 P2-6、P2-10）。
- `createFeature` 的 `sddWorkbench/locked` 与 `setPhase` 相同，映射到 C-23；新建对话框保留全部输入与 slug，锁释放后可原样重试。
- `main` 槽位的 `store` 按 `StoreDecl` 提供；`createWorkbenchStore` 返回共享 handle 或 `create()` 工厂，与 `ui-plugin-manager` 的 `{ ...handle, create }` 形态一致（评审 P2-9）。

## 9. 实现回写（2026-11-28）

实现落在 `packages/experimental/sdd-workbench`。以下偏差已按当前 AC 与项目编译面收敛，并保留为后续维护依据：

- **新建使用 `appendRow`**：`moveRow` 要求目标行已存在，适合阶段移动与索引修复；新建时行尚不存在，改用同文件的 `appendRow`。两者共用列形态、转义与插入位置规则。这样并发目标目录仍由目录预留与 `createIfAbsent` 返回 `conflict`（AC-07），不会因编号重试改写目标。
- **目录预留**：新建在 `lstat` 之后用非递归 `mkdir(dir)` 预留目标目录，`EEXIST` 直接返回 `conflict`。仅靠 BRIEF 的 `createIfAbsent` 无法覆盖“并发者已建目录但尚未写 BRIEF”的窗口。失败回滚会尽力删除 `context/` 与空目录；目录中仍有外部文件时保留路径并写入 `leftoverPath`。
- **快照增加 `specsExist`**：C-12（没有 mai-specs）与 C-13（没有 Feature）需要区分；`buildFrame` 在 `listDir` 捕获 `FS_NOT_FOUND` 时置为 false。该字段只用于空状态文案。
- **Host 只窄化外部服务**：`workspaceRegistry` 与可选的 `sandboxPolicy` 通过结构接口读取（`get(...).path`、`defaultMode`），不把 Workspace/沙箱的传递声明图带进包编译面；`sandboxPolicy` 用 `ctx.get` 读取，避免属性代理要求注入。
- **类型拆分**：`WorkspaceId` 在线上类型中为 `string`，`Phase`/`RoadmapSection` 放在 `src/phases.ts`，`PROFILES`/`PRIORITIES` 放在 `src/options.ts`，保证 `src/types.ts` 仍为纯类型且双端可编译；Host 专属路径类型在 `src/host/types.ts`。
- **文档读取单独成文件**：`src/host/document.ts` 承担 `readDocument` 的布局解析、符号链接拒绝、包含性校验与 1 MiB 上限。
- **预览渲染**：客户端没有共享 Markdown 渲染器，`DocumentView` 使用只读 `<pre>` 展示文本；不影响 AC-05 的只读与路径要求，已在 README 的已知限制中记录。
- **测试**：`tests/format.host.spec.ts`、`tests/numbering.host.spec.ts`、`tests/operations.host.spec.ts`、`tests/composition.host.spec.ts`（Loader + fs-sandbox + sandbox-policy + typert registry）与 `tests/store.client.spec.ts`；测试计划本身尚未整体执行。
