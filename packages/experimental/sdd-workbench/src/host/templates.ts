/** Initial BRIEF, material index, and ROADMAP content, matching `my-create-feature`. */

import type { CreateFeatureRequest } from '../types.ts'
import { sanitizeInline } from './brief.ts'

export { PRIORITIES, PROFILES } from '../options.ts'

/** ROADMAP used when the file does not exist yet. */
export const DEFAULT_ROADMAP = `# 需求路线图

## 规划中

| 需求 | 标题 | 规格 | 优先级 | 说明 |
|---|---|---|---|---|

## 进行中

| 需求 | 标题 | 规格 | 优先级 | 说明 |
|---|---|---|---|---|

## 已完成

| 需求 | 标题 | 规格 | 优先级 | 说明 |
|---|---|---|---|---|
`

/**
 * Render the initial BRIEF for a new Feature.
 * @param id - allocated three-digit id.
 * @param request - validated creation input.
 * @returns complete BRIEF text.
 */
export function renderBriefTemplate(id: string, request: CreateFeatureRequest): string {
  return `# ${id}: ${sanitizeInline(request.title)}

| 项 | 值 |
|---|---|
| Phase | draft |
| Profile | ${sanitizeInline(request.profile)} |
| 优先级 | ${sanitizeInline(request.priority)} |
| 负责人 | 待填 |
| 目标日期 | 待填 |
| 涉及子系统 | 待补充 |

## 一句话描述

${sanitizeBlock(request.summary) || '待补充。'}

## 背景

${sanitizeBlock(request.background ?? '') || '待补充。'}

## 关键决策

待补充。

## 上下文索引

- [素材索引](context/_INDEX.md)
`
}

/**
 * Render the initial material index for a new Feature.
 * @param id - allocated three-digit id.
 * @returns complete `context/_INDEX.md` text.
 */
export function renderIndexTemplate(id: string): string {
  // Byte parity with `my-create-feature` rendering its index template with no
  // materials, findings, or questions (tests/templates.host.spec.ts).
  return `# 素材索引 — ${id}

| 文件 | 类型 | 来源与原名 | 关键内容摘要 | 收集日期 | 派生自 |
|---|---|---|---|---|---|


## 关键发现



## 开放问题


`
}

function sanitizeBlock(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
}
