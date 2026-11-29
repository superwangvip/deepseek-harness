/** Feature numbering parity with `my-create-feature`. */

/** Numbers already used and whether the project still carries legacy `Feature-` ids. */
export interface UsedNumbers {
  readonly used: ReadonlySet<number>
  readonly legacy: boolean
}

/**
 * Collect every reserved number from Feature directory names and ROADMAP rows and links.
 * @param featureDirs - direct children of `mai-specs` that look like `NNN-slug`.
 * @param roadmapText - ROADMAP text, or an empty string when absent.
 * @returns reserved numbers and the legacy-numbering flag.
 */
export function scanUsedNumbers(featureDirs: readonly string[], roadmapText: string): UsedNumbers {
  const used = new Set<number>()
  let legacy = /\bFeature-\d+\b/.test(roadmapText)
  for (const name of featureDirs) {
    if (/^Feature-\d+/.test(name)) legacy = true
    const match = /^(\d{3})-(.+)$/.exec(name)
    if (match !== null) used.add(Number(match[1]))
  }
  for (const line of roadmapText.split(/\r?\n/)) {
    const id = /^\s*\|\s*(\d{3})\s*\|/.exec(line)
    if (id !== null) used.add(Number(id[1]))
    for (const link of line.matchAll(/(?:^|[(/])(\d{3})-([^/\s()]+)\/BRIEF\.md\b/g)) used.add(Number(link[1]))
  }
  return { used, legacy }
}

/**
 * Choose the next number: descending from the lowest used number, wrapping at 000.
 * @param used - reserved numbers.
 * @returns the next three-digit id, or undefined when all 1000 are used.
 */
export function nextFeatureId(used: ReadonlySet<number>): string | undefined {
  if (used.size >= 1000) return undefined
  const lowest = used.size === 0 ? 1000 : Math.min(...used)
  let next = (lowest + 999) % 1000
  while (used.has(next)) next = (next + 999) % 1000
  return String(next).padStart(3, '0')
}

/**
 * Whether a slug satisfies the initializer's contract.
 * @param slug - candidate slug.
 * @returns whether it is 1–64 lowercase letters, digits, and single hyphens with alphanumeric ends.
 */
export function validSlug(slug: string): boolean {
  return slug.length <= 64 && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(slug)
}
