/** ROADMAP.md parsing, row moving, and rendering. */

import type { RoadmapSection } from '../phases.ts'
import { joinLines, splitLines } from './lines.ts'

/** One recognized Feature row inside a managed ROADMAP section. */
export interface RoadmapRow {
  readonly id: string
  readonly slug: string
  readonly title: string
  readonly profile: string
  readonly priority: string
  readonly summary: string
  readonly line: number
  readonly section: Exclude<RoadmapSection, 'unlisted'>
}

/** One managed section's table geometry. */
export interface RoadmapSectionTable {
  readonly kind: Exclude<RoadmapSection, 'unlisted'>
  readonly headingLine: number
  readonly headerLine: number
  readonly columns: 4 | 5
  readonly columnIndex: Readonly<Record<'id' | 'title' | 'profile' | 'priority' | 'summary', number>>
  readonly rowLines: readonly number[]
  readonly endLine: number
}

/** Parsed ROADMAP, ready for row edits. */
export interface RoadmapDoc {
  readonly lines: string[]
  readonly eol: '\n' | '\r\n'
  readonly finalNewline: boolean
  readonly sections: readonly RoadmapSectionTable[]
  readonly headings: Partial<Record<Exclude<RoadmapSection, 'unlisted'>, number>>
  readonly rows: readonly RoadmapRow[]
}

/** A ROADMAP that cannot be edited without guessing. */
export class RoadmapFormatError extends Error {
  override readonly name = 'RoadmapFormatError'
}

const HEADING_OF: Readonly<Record<Exclude<RoadmapSection, 'unlisted'>, string>> = {
  planned: '规划中',
  active: '进行中',
  done: '已完成',
}

const SECTION_OF_HEADING: Readonly<Record<string, Exclude<RoadmapSection, 'unlisted'>>> = {
  '规划中': 'planned',
  '进行中': 'active',
  '已完成': 'done',
}

const COLUMNS_5 = ['需求', '标题', '规格', '优先级', '说明'] as const
const COLUMNS_4 = ['需求', '标题', '优先级', '说明'] as const

/**
 * Parse the managed sections of one ROADMAP.
 * @param text - complete ROADMAP text.
 * @returns the parsed document.
 * @throws RoadmapFormatError for duplicate ids, multiple tables in one managed section, or a malformed table.
 */
export function parseRoadmap(text: string): RoadmapDoc {
  const source = splitLines(text)
  const lines = source.lines
  const headings: Partial<Record<Exclude<RoadmapSection, 'unlisted'>, number>> = {}
  const sections: RoadmapSectionTable[] = []
  const rows: RoadmapRow[] = []
  const seen = new Set<string>()

  for (let index = 0; index < lines.length; index++) {
    const match = /^##\s+(.+?)\s*$/.exec(lines[index] ?? '')
    if (match === null) continue
    const kind = SECTION_OF_HEADING[match[1] ?? '']
    if (kind === undefined) continue
    if (headings[kind] !== undefined) throw new RoadmapFormatError(`duplicate ROADMAP section: ${match[1]}`)
    headings[kind] = index
    let cursor = index + 1
    while (cursor < lines.length && lines[cursor]?.trim() === '') cursor++
    const firstLine = lines[cursor]
    if (firstLine === undefined || !firstLine.startsWith('|')) continue
    const table = readTable(kind, index, cursor, lines)
    sections.push(table.table)
    for (const row of table.rows) {
      if (seen.has(row.id)) throw new RoadmapFormatError(`duplicate ROADMAP id: ${row.id}`)
      seen.add(row.id)
      rows.push(row)
    }
    index = table.table.endLine
  }

  return { ...source, sections, headings, rows }
}

function readTable(
  kind: Exclude<RoadmapSection, 'unlisted'>, headingLine: number, headerLine: number, lines: readonly string[],
): { table: RoadmapSectionTable; rows: RoadmapRow[] } {
  const header = splitCells(lines[headerLine] ?? '')
  const columns = columnsOf(header)
  if (columns === undefined) throw new RoadmapFormatError(`unexpected ROADMAP header in ${HEADING_OF[kind]}`)
  const separator = splitCells(lines[headerLine + 1] ?? '')
  if (separator.length !== columns.names.length || !separator.every(cell => /^:?-{3,}:?$/.test(cell))) {
    throw new RoadmapFormatError(`malformed ROADMAP separator in ${HEADING_OF[kind]}`)
  }
  const columnIndex = Object.fromEntries(columns.names.map((name, position) => [name, position])) as Record<string, number>
  const idColumn = columnIndex['需求']
  const titleColumn = columnIndex['标题']
  const priorityColumn = columnIndex['优先级']
  const summaryColumn = columnIndex['说明']
  if (idColumn === undefined || titleColumn === undefined || priorityColumn === undefined || summaryColumn === undefined) {
    throw new RoadmapFormatError(`unexpected ROADMAP header in ${HEADING_OF[kind]}`)
  }
  const index: Record<'id' | 'title' | 'profile' | 'priority' | 'summary', number> = {
    id: idColumn,
    title: titleColumn,
    priority: priorityColumn,
    summary: summaryColumn,
    profile: columnIndex['规格'] ?? -1,
  }
  const rowLines: number[] = []
  const rows: RoadmapRow[] = []
  let endLine = headerLine + 1
  for (let indexOfLine = headerLine + 2; indexOfLine < lines.length; indexOfLine++) {
    const line = lines[indexOfLine]
    if (line === undefined || line.trim() === '') {
      endLine = indexOfLine - 1
      break
    }
    if (/^##\s/.test(line)) {
      endLine = indexOfLine - 1
      break
    }
    if (!line.startsWith('|')) {
      endLine = indexOfLine - 1
      break
    }
    const cells = splitCells(line)
    if (cells[0] === '需求' && columnsOf(cells) !== undefined) {
      throw new RoadmapFormatError(`second ROADMAP table in ${HEADING_OF[kind]}`)
    }
    if (cells.length !== header.length) {
      throw new RoadmapFormatError(`row has ${cells.length} cells, expected ${header.length}`)
    }
    endLine = indexOfLine
    rowLines.push(indexOfLine)
    const row = readRow(kind, cells, index, indexOfLine)
    if (row !== undefined) rows.push(row)
  }
  return {
    table: {
      kind, headingLine, headerLine, columns: columns.count,
      columnIndex: columnIndex as Readonly<Record<'id' | 'title' | 'profile' | 'priority' | 'summary', number>>,
      rowLines, endLine,
    },
    rows,
  }
}

function nextRowLine(table: RoadmapSectionTable): number {
  const last = table.rowLines[table.rowLines.length - 1]
  return last === undefined ? table.headerLine + 2 : last + 1
}

function columnsOf(header: readonly string[]): { names: readonly string[]; count: 4 | 5 } | undefined {
  if (sameCells(header, COLUMNS_5)) return { names: COLUMNS_5, count: 5 }
  if (sameCells(header, COLUMNS_4)) return { names: COLUMNS_4, count: 4 }
  return undefined
}

function sameCells(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((cell, index) => cell === right[index])
}

function readRow(
  section: Exclude<RoadmapSection, 'unlisted'>, cells: readonly string[],
  index: Record<'id' | 'title' | 'profile' | 'priority' | 'summary', number>, line: number,
): RoadmapRow | undefined {
  const id = cells[index.id] ?? ''
  if (!/^\d{3}$/.test(id)) return undefined
  const link = /^\[(.*)\]\((\d{3})-([^/]+)\/BRIEF\.md\)$/.exec(cells[index.title] ?? '')
  if (link === null || link[2] !== id) return undefined
  const rawSummary = cells[index.summary] ?? ''
  const profile = index.profile >= 0 ? decodeCell(cells[index.profile] ?? '') : profileOfSummary(rawSummary)
  return {
    id,
    slug: link[3] ?? '',
    title: decodeTitle(link[1] ?? ''),
    profile,
    priority: decodeCell(cells[index.priority] ?? ''),
    summary: index.profile >= 0 ? decodeCell(rawSummary) : summaryOfCell(rawSummary),
    line,
    section,
  }
}

function profileOfSummary(cell: string): string {
  const match = /^规格：(.*?)；/.exec(cell)
  return match === null ? '' : decodeCell(match[1] ?? '')
}

function summaryOfCell(cell: string): string {
  const match = /^规格：.*?；(.*)$/.exec(cell)
  return decodeCell(match === null ? cell : match[1] ?? '')
}

/**
 * Move one row to a target section and rewrite it in that section's column shape.
 * @param doc - parsed ROADMAP.
 * @param id - Feature id to move.
 * @param target - destination section.
 * @param patch - fields to replace on the rendered row.
 * @returns the rewritten document.
 * @throws RoadmapFormatError when the id is absent or duplicated.
 */
export function moveRow(
  doc: RoadmapDoc, id: string, target: Exclude<RoadmapSection, 'unlisted'>, patch: Partial<RoadmapRow>,
): RoadmapDoc {
  const matches = doc.rows.filter(row => row.id === id)
  if (matches.length !== 1) throw new RoadmapFormatError(`expected one row for ${id}, found ${matches.length}`)
  const source = matches[0]
  if (source === undefined) throw new RoadmapFormatError(`expected one row for ${id}, found none`)
  const row: RoadmapRow = {
    id,
    slug: patch.slug ?? source.slug,
    title: patch.title ?? source.title,
    profile: patch.profile ?? source.profile,
    priority: patch.priority ?? source.priority,
    summary: patch.summary ?? source.summary,
    line: source.line,
    section: target,
  }
  const lines = [...doc.lines]
  const removed = source.line
  lines.splice(removed, 1)

  const targetTable = doc.sections.find(section => section.kind === target)
  const heading = doc.headings[target]
  const rendered = renderRow(row, targetTable?.columns ?? 5)

  if (targetTable !== undefined) {
    const base = nextRowLine(targetTable)
    lines.splice(base > removed ? base - 1 : base, 0, rendered)
    return { ...doc, lines }
  }
  if (heading !== undefined) {
    const after = heading > removed ? heading : heading + 1
    lines.splice(after, 0, '', headerOf(5), separatorOf(5, 5), rendered)
    return { ...doc, lines }
  }
  lines.push('', `## ${HEADING_OF[target]}`, '', headerOf(5), separatorOf(5, 5), rendered)
  return { ...doc, lines }
}

/**
 * Append a new row to one section, creating the section or its table when absent.
 * @param doc - parsed ROADMAP.
 * @param target - destination section.
 * @param row - row to insert.
 * @returns the rewritten document.
 */
export function appendRow(
  doc: RoadmapDoc, target: Exclude<RoadmapSection, 'unlisted'>, row: RoadmapRow,
): RoadmapDoc {
  const targetTable = doc.sections.find(section => section.kind === target)
  const heading = doc.headings[target]
  const lines = [...doc.lines]
  const rendered = renderRow({ ...row, section: target }, targetTable?.columns ?? 5)
  if (targetTable !== undefined) {
    lines.splice(nextRowLine(targetTable), 0, rendered)
    return { ...doc, lines }
  }
  if (heading !== undefined) {
    lines.splice(heading + 1, 0, '', headerOf(5), separatorOf(5, 5), rendered)
    return { ...doc, lines }
  }
  lines.push('', `## ${HEADING_OF[target]}`, '', headerOf(5), separatorOf(5, 5), rendered)
  return { ...doc, lines }
}

/**
 * Serialize with the source's EOL and final-newline state.
 * @param doc - parsed ROADMAP.
 * @returns complete ROADMAP text.
 */
export function renderRoadmap(doc: RoadmapDoc): string {
  return joinLines({ lines: doc.lines, eol: doc.eol, finalNewline: doc.finalNewline })
}

/**
 * Render one row in the target table's column shape.
 * @param row - row values.
 * @param columns - 4 or 5 columns.
 * @returns the Markdown table row.
 */
export function renderRow(row: RoadmapRow, columns: 4 | 5): string {
  const link = `[${escapeLinkText(row.title)}](${row.id}-${row.slug}/BRIEF.md)`
  return columns === 5
    ? `| ${row.id} | ${link} | ${escapeCell(row.profile)} | ${escapeCell(row.priority)} | ${escapeCell(row.summary)} |`
    : `| ${row.id} | ${link} | ${escapeCell(row.priority)} | 规格：${escapeCell(row.profile)}；${escapeCell(row.summary)} |`
}

/**
 * Cell escape matches the initializer's `table()`: backslash, pipe, then line breaks to `<br>`.
 * @param value - raw cell text.
 * @returns escaped cell text.
 */
export function escapeCell(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/\r?\n/g, '<br>')
}

/**
 * Link text additionally escapes brackets so a title cannot close the Markdown link.
 * @param value - raw link text.
 * @returns escaped link text.
 */
export function escapeLinkText(value: string): string {
  return escapeCell(value).replaceAll('[', '\\[').replaceAll(']', '\\]')
}

/** Header row for a five-column table. */
export function headerOf(_columns: 5): string {
  return '| 需求 | 标题 | 规格 | 优先级 | 说明 |'
}

/** Separator row for a five-column table. */
export function separatorOf(_columns: 5, _count: 5): string {
  return '| --- | --- | --- | --- | --- |'
}

/** Section heading line for a target section. */
export function headingOf(section: Exclude<RoadmapSection, 'unlisted'>): string {
  return `## ${HEADING_OF[section]}`
}

function splitCells(line: string): string[] {
  const trimmed = line.trim()
  const body = trimmed.replace(/^\|/, '').replace(/\|$/, '')
  const cells: string[] = []
  let current = ''
  for (let index = 0; index < body.length; index++) {
    const char = body[index]
    if (char === '\\') {
      const next = body[index + 1]
      if (next !== undefined) {
        current += char + next
        index++
        continue
      }
    }
    if (char === '|') {
      cells.push(current.trim())
      current = ''
      continue
    }
    if (char !== undefined) current += char
  }
  cells.push(current.trim())
  return cells
}

function decodeCell(value: string): string {
  return value.replace(/\\([\\|[\]])/g, '$1').replace(/<br\s*\/?>/gi, ' ').trim()
}

function decodeTitle(value: string): string {
  return decodeCell(value.replaceAll('\\[', '[').replaceAll('\\]', ']'))
}
