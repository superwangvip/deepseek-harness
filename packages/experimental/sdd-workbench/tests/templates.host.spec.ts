/** Template parity with the `my-create-feature` initializer (DT-07). */

import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { CreateFeatureRequest } from '../src/types.ts'
import { DEFAULT_ROADMAP, renderBriefTemplate, renderIndexTemplate } from '../src/host/templates.ts'

// Frozen copies of the `my-create-feature` skill templates (2026-11-29), so the
// two writers cannot drift apart silently. Refresh by re-copying from
// ~/.my-ai-infra/runtime/assets/skills/my-create-feature/template/ and updating
// the date here together with any intentional structural change.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/my-create-feature')

const REQUEST: CreateFeatureRequest = {
  workspaceId: 'ws',
  title: '终端面板',
  slug: 'terminal-panel',
  priority: 'P2',
  profile: 'standard',
  summary: '侧边栏终端',
}

/** Apply the same one-pass substitution `init-feature.mjs` performs. */
function render(source: string, values: Record<string, string>): string {
  let output = source
  for (const [key, value] of Object.entries(values)) {
    output = output.replaceAll(`{{${key}}}`, value)
  }
  return output
}

describe('template parity with my-create-feature', () => {
  it('renders a BRIEF byte-identical to the initializer', async () => {
    const reference = await readFile(join(ROOT, 'feature/BRIEF.md'), 'utf8')
    const expected = render(reference, {
      FEATURE_ID: '999',
      TITLE: '终端面板',
      PROFILE: 'standard',
      PRIORITY: 'P2',
      OWNER: '待填',
      TARGET_DATE: '待填',
      MODULES: '待补充',
      SUMMARY: '侧边栏终端',
      BACKGROUND: '待补充。',
    })
    expect(renderBriefTemplate('999', REQUEST)).toBe(expected)
  })

  it('renders an empty material index byte-identical to the initializer', async () => {
    const reference = await readFile(join(ROOT, 'feature/context/_INDEX.md'), 'utf8')
    const expected = render(reference, {
      FEATURE_ID: '999',
      MATERIAL_ROWS: '',
      FINDINGS: '',
      QUESTIONS: '',
    })
    expect(renderIndexTemplate('999')).toBe(expected)
  })

  it('uses the initializer ROADMAP byte-for-byte as its default', async () => {
    expect(DEFAULT_ROADMAP).toBe(await readFile(join(ROOT, 'ROADMAP.md'), 'utf8'))
  })
})
