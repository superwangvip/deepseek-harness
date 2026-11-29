import { describe, expect, it } from 'vitest'
import { parseBrief, renderMeta, renderTitle, sanitizeInline } from '../src/host/brief.ts'
import { moveRow, parseRoadmap, renderRoadmap, renderRow } from '../src/host/roadmap.ts'

const BRIEF = `# 999: SDD 工作台

| 项 | 值 |
|---|---|
| Phase | draft |
| Profile | standard |
| 优先级 | P1 |

## 一句话描述

在侧边栏浏览 Feature。

## 背景

背景正文。
`

const ROADMAP = `# 需求路线图

## 规划中

| 需求 | 标题 | 规格 | 优先级 | 说明 |
|---|---|---|---|---|
| 999 | [SDD 工作台](999-sdd-workbench/BRIEF.md) | standard | P1 | 侧边栏导航 |

## 进行中

| 需求 | 标题 | 优先级 | 说明 |
|---|---|---|---|
| 998 | [终端面板](998-terminal-panel/BRIEF.md) | P2 | 规格：simple；终端 |
`

describe('BRIEF format', () => {
  it('reads the H1, metadata rows, and summary paragraph', () => {
    expect(parseBrief(BRIEF)).toMatchObject({
      id: '999',
      title: 'SDD 工作台',
      phase: 'draft',
      profile: 'standard',
      priority: 'P1',
      summary: '在侧边栏浏览 Feature。',
    })
  })

  it('replaces one metadata row and keeps CRLF and the rest of the file', () => {
    const crlf = BRIEF.replaceAll('\n', '\r\n')
    const next = renderMeta(crlf, 'Phase', 'dev')
    expect(next).toContain('| Phase | dev |')
    expect(next).toContain('\r\n## 背景\r\n')
    expect(next.startsWith('# 999:')).toBe(true)
  })

  it('folds line breaks out of the H1 title', () => {
    const next = renderTitle(BRIEF, '第一行\n第二行')
    expect(next.split('\n')[0]).toBe('# 999: 第一行 第二行')
  })

  it('rejects an empty title and a missing metadata table', () => {
    expect(() => renderTitle(BRIEF, '   ')).toThrow('empty title')
    expect(() => renderMeta('# 999: x', 'Phase', 'dev')).toThrow('missing metadata table')
  })

  it('folds control characters and whitespace', () => {
    expect(sanitizeInline(' a\u0000b \n c ')).toBe('a b c')
  })
})

describe('ROADMAP format', () => {
  it('reads 5-column and 4-column sections', () => {
    const doc = parseRoadmap(ROADMAP)
    expect(doc.rows).toHaveLength(2)
    expect(doc.rows[0]).toMatchObject({ id: '999', slug: 'sdd-workbench', profile: 'standard', priority: 'P1', section: 'planned' })
    expect(doc.rows[1]).toMatchObject({ id: '998', profile: 'simple', priority: 'P2', summary: '终端', section: 'active' })
  })

  it('moves a row into the target section and keeps its column shape', () => {
    const next = renderRoadmap(moveRow(parseRoadmap(ROADMAP), '999', 'active', {}))
    const active = next.slice(next.indexOf('## 进行中'))
    expect(active).toContain('| 999 | [SDD 工作台](999-sdd-workbench/BRIEF.md) | P1 | 规格：standard；侧边栏导航 |')
    expect(next.slice(0, next.indexOf('## 进行中'))).not.toContain('| 999 |')
  })

  it('escapes pipes, brackets, backslashes, and line breaks when rendering a row', () => {
    const row = renderRow({
      id: '997', slug: 'edge', title: 'a|b[c]\\d', profile: 'simple', priority: 'P0',
      summary: 'line1\nline2', line: 0, section: 'planned',
    }, 5)
    expect(row).toBe('| 997 | [a\\|b\\[c\\]\\\\d](997-edge/BRIEF.md) | simple | P0 | line1<br>line2 |')
  })

  it('creates a missing section as a five-column table', () => {
    const source = '# 需求路线图\n\n## 规划中\n\n| 需求 | 标题 | 规格 | 优先级 | 说明 |\n|---|---|---|---|---|\n| 999 | [A](999-a/BRIEF.md) | standard | P1 | s |\n'
    const next = renderRoadmap(moveRow(parseRoadmap(source), '999', 'done', {}))
    expect(next).toContain('## 已完成')
    expect(next).toContain('| 需求 | 标题 | 规格 | 优先级 | 说明 |')
    expect(next).toContain('| 999 | [A](999-a/BRIEF.md) | standard | P1 | s |')
  })

  it('rejects duplicate ids and unexpected headers', () => {
    const duplicate = ROADMAP.replace(
      '| 999 | [SDD 工作台](999-sdd-workbench/BRIEF.md) | standard | P1 | 侧边栏导航 |',
      '| 999 | [SDD 工作台](999-sdd-workbench/BRIEF.md) | standard | P1 | 侧边栏导航 |\n'
      + '| 999 | [Again](999-again/BRIEF.md) | standard | P1 | x |',
    )
    expect(() => parseRoadmap(duplicate)).toThrow('duplicate ROADMAP id')
    const bad = '## 规划中\n\n| 需求 | 标题 | 说明 |\n|---|---|---|\n'
    expect(() => parseRoadmap(bad)).toThrow('unexpected ROADMAP header')
  })
})
