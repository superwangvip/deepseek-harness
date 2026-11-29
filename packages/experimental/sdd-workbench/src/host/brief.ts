/** BRIEF.md parsing and row-level rendering. */

import { joinLines, splitLines } from './lines.ts'

/** Fields the workbench reads from one BRIEF. */
export interface BriefMeta {
  readonly id: string
  readonly title: string
  readonly phase?: string
  readonly profile?: string
  readonly priority?: string
  readonly summary?: string
  readonly metaLine: Partial<Record<'phase' | 'profile' | 'priority', number>>
  readonly titleLine?: number
  readonly summaryLines?: readonly number[]
}

/** A BRIEF that cannot be rendered without guessing. */
export class BriefFormatError extends Error {
  override readonly name = 'BriefFormatError'
}

const META_HEADER = /^\|\s*项\s*\|\s*值\s*\|\s*$/
const H1 = /^#\s+(\d{3})\s*:\s*(.*)$/
const KV = /^\|\s*([^|]+?)\s*\|\s*(.*?)\s*\|\s*$/
const SUMMARY_HEADING = /^##\s+一句话描述\s*$/

/**
 * Read the stable BRIEF fields without touching the rest of the document.
 * @param text - complete BRIEF text.
 * @returns parsed metadata, or undefined when the H1 or metadata table is absent.
 */
export function parseBrief(text: string): BriefMeta | undefined {
  const doc = splitLines(text)
  const h1Index = doc.lines.findIndex(line => H1.test(line))
  if (h1Index < 0) return undefined
  const h1Line = doc.lines[h1Index]
  const h1 = h1Line === undefined ? null : H1.exec(h1Line)
  if (h1 === null || h1[1] === undefined || h1[2] === undefined) return undefined
  const id = h1[1]
  const title = h1[2]

  const header = doc.lines.findIndex(line => META_HEADER.test(line))
  if (header < 0) return undefined
  const metaLine: Partial<Record<'phase' | 'profile' | 'priority', number>> = {}
  for (let index = header + 2; index < doc.lines.length; index++) {
    const line = doc.lines[index]
    const row = line === undefined ? null : KV.exec(line)
    if (row === null || row[1] === undefined) break
    const key = row[1].trim()
    if (key === 'Phase') metaLine.phase = index
    else if (key === 'Profile') metaLine.profile = index
    else if (key === '优先级') metaLine.priority = index
  }

  const heading = doc.lines.findIndex(line => SUMMARY_HEADING.test(line))
  const summary = heading < 0 ? undefined : firstParagraph(doc.lines, heading + 1)
  return {
    id,
    title: title.trim(),
    ...valueAt(doc.lines, metaLine.phase, 'phase'),
    ...valueAt(doc.lines, metaLine.profile, 'profile'),
    ...valueAt(doc.lines, metaLine.priority, 'priority'),
    ...(summary === undefined ? {} : { summary: summary.text, summaryLines: summary.lines }),
    metaLine,
    titleLine: h1Index,
  }
}

function valueAt<K extends 'phase' | 'profile' | 'priority'>(
  lines: readonly string[], index: number | undefined, key: K,
): Partial<Record<K, string>> {
  if (index === undefined) return {}
  const line = lines[index]
  const row = line === undefined ? null : KV.exec(line)
  if (row === null || row[2] === undefined) return {}
  return { [key]: row[2].trim() } as Partial<Record<K, string>>
}

function firstParagraph(lines: readonly string[], start: number): { text: string; lines: number[] } | undefined {
  let index = start
  while (index < lines.length && lines[index]?.trim() === '') index++
  const first = lines[index]
  if (first === undefined || first.startsWith('#')) return undefined
  const used: number[] = []
  const parts: string[] = []
  while (index < lines.length) {
    const line = lines[index]
    if (line === undefined || line.trim() === '' || line.startsWith('#')) break
    used.push(index)
    parts.push(line.trim())
    index++
  }
  return parts.length === 0 ? undefined : { text: parts.join(' '), lines: used }
}

/**
 * One-line values never carry line breaks or control characters: fold them to
 * single spaces so one value cannot become two lines.
 * @param value - user-supplied text.
 * @returns the folded value.
 */
export function sanitizeInline(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * Replace exactly one existing metadata row; a missing row is an error, never an append.
 * @param text - complete BRIEF text.
 * @param key - row key to replace.
 * @param value - new value.
 * @returns the rewritten BRIEF.
 */
export function renderMeta(text: string, key: 'Phase' | '优先级', value: string): string {
  const doc = splitLines(text)
  const header = doc.lines.findIndex(line => META_HEADER.test(line))
  if (header < 0) throw new BriefFormatError('missing metadata table')
  const rowPattern = new RegExp(`^\\|\\s*${key}\\s*\\|`)
  const index = doc.lines.findIndex((line, position) => position > header && rowPattern.test(line))
  if (index < 0) throw new BriefFormatError(`missing metadata row: ${key}`)
  const line = doc.lines[index]
  if (line === undefined || !KV.test(line)) throw new BriefFormatError('malformed metadata row')
  doc.lines[index] = `| ${key} | ${sanitizeInline(value)} |`
  return joinLines(doc)
}

/**
 * Rewrite the H1 title only; the directory and slug never change.
 * @param text - complete BRIEF text.
 * @param title - new title.
 * @returns the rewritten BRIEF.
 */
export function renderTitle(text: string, title: string): string {
  const clean = sanitizeInline(title)
  if (clean === '') throw new BriefFormatError('empty title')
  const doc = splitLines(text)
  const index = doc.lines.findIndex(line => H1.test(line))
  if (index < 0) throw new BriefFormatError('missing H1')
  const line = doc.lines[index]
  const match = line === undefined ? null : H1.exec(line)
  if (match === null || match[1] === undefined) throw new BriefFormatError('malformed H1')
  doc.lines[index] = `# ${match[1]}: ${clean}`
  return joinLines(doc)
}
