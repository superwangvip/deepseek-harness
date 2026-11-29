// @vitest-environment jsdom
/** Whole-client composition: the panel boots through the assembled Web client and streams its Feature list. */

import { join } from 'node:path'
import { fireEvent, screen } from '@testing-library/react'
import { describe, expect } from 'vitest'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { openStream } from '@deepseek-ai/dsh-remote-mock'
import {
  bundleRoster, ClientRoster, createClientTest, webApp,
} from '@deepseek-ai/dsh-client-test-runtime/src/assembly/index.ts'
import type { FeatureListFrame, FeatureRow } from '../src/types.ts'

const SELF = '@deepseek-ai/dsh-sdd-workbench'
/** This package's root, where its own bundle patch and manifest resolve. */
const ANCHOR = join(process.cwd(), 'packages/experimental/sdd-workbench')
/** The optional bundle is not part of the web profile; compose its row beside the profile's own. */
const ROSTER = ClientRoster.of([
  ...webApp.rows,
  ...bundleRoster([SELF], ANCHOR).rows,
])
const it = createClientTest({ roster: ROSTER }, { mount: true })
/** The first boot pays the cold module transform of the whole Web client cone. */
const BOOT_TIMEOUT_MS = 120_000

const WORKSPACE = {
  workspaceId: 'ws',
  path: '/work/ws',
  title: 'WS',
  sessionIds: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

function feature(overrides: Partial<FeatureRow> = {}): FeatureRow {
  return {
    id: '999', slug: 'panel', title: '终端面板', phase: 'draft', recognized: true,
    profile: 'standard', priority: 'P1', summary: '一句话描述', section: 'planned', indexMismatch: false,
    briefVersion: 'b1', roadmapVersion: 'r1', artifacts: [], ...overrides,
  }
}

function frame(features: readonly FeatureRow[]): FeatureListFrame {
  return {
    revision: 1, workspaceId: 'ws', readOnly: false, degraded: false, specsExist: true,
    layout: [], diagnostics: [], features,
  }
}

describe('SDD workbench client face through the assembled Web client', () => {
  it('opens the panel from the sidebar and renders the streamed Feature list', async ({ mock, start }) => {
    mock.load({
      stream: {
        'workspace/follow': openStream([
          { type: 'baseline', value: { items: [WORKSPACE], archivedSessionIds: [], pinnedSessionIds: [] } },
        ]),
      },
    })
    // A workspace makes the shell start session restoration; this fixture has
    // no sessions, so the create fails and the shell keeps rendering.
    mock.unary('session/create', {
      ok: false,
      error: new RemoteError('gateway/bad-request', 'no sessions in this fixture', {}),
    })
    const client = await start()
    mock.stream('sddWorkbench/follow', openStream([frame([feature()])]))

    const entry = await screen.findByRole('button', { name: 'my-ai-infra Workbench' })
    fireEvent.click(entry)

    // The store reads `remote.sddWorkbench` on a context that injects it; a
    // failure here surfaces as the read-failed panel instead of the list.
    expect(await screen.findByText('终端面板')).toBeTruthy()
    expect(screen.queryByText("Couldn't read mai-specs")).toBeNull()
    await client.flush()
  }, BOOT_TIMEOUT_MS)
})
