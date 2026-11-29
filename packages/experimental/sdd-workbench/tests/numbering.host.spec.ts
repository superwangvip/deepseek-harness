import { describe, expect, it } from 'vitest'
import { nextFeatureId, scanUsedNumbers, validSlug } from '../src/host/numbering.ts'

describe('Feature numbering', () => {
  it('starts at 999 and descends from the lowest used number', () => {
    expect(nextFeatureId(new Set())).toBe('999')
    expect(nextFeatureId(new Set([999]))).toBe('998')
    expect(nextFeatureId(new Set([999, 998, 997]))).toBe('996')
    expect(nextFeatureId(new Set([5]))).toBe('004')
    expect(nextFeatureId(new Set([0]))).toBe('999')
  })

  it('wraps across 000 and reports an exhausted space', () => {
    expect(nextFeatureId(new Set([999, 0]))).toBe('998')
    const all = new Set(Array.from({ length: 1000 }, (_, index) => index))
    expect(nextFeatureId(all)).toBeUndefined()
  })

  it('counts directory cells and BRIEF links, not dates or prose', () => {
    const roadmap = [
      '| 999 | [A](999-a/BRIEF.md) | standard | P1 | 2026-11-28 |',
      '| 997 | no link | standard | P1 | x |',
      'prose mentioning 2026 and 123',
    ].join('\n')
    const scanned = scanUsedNumbers(['999-a', '998-b', 'not-a-feature'], roadmap)
    expect([...scanned.used].sort()).toEqual([997, 998, 999])
    expect(scanned.legacy).toBe(false)
  })

  it('flags legacy Feature- numbering in a directory or ROADMAP', () => {
    expect(scanUsedNumbers(['Feature-001-x'], '').legacy).toBe(true)
    expect(scanUsedNumbers([], '| 001 | Feature-001 |').legacy).toBe(true)
  })

  it('accepts only the initializer slug contract', () => {
    expect(validSlug('terminal-panel')).toBe(true)
    expect(validSlug('a')).toBe(true)
    expect(validSlug('-a')).toBe(false)
    expect(validSlug('a-')).toBe(false)
    expect(validSlug('A')).toBe(false)
    expect(validSlug('a_b')).toBe(false)
    expect(validSlug('a'.repeat(65))).toBe(false)
  })
})
