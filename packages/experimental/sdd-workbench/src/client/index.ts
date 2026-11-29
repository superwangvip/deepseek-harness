/** Browser entry: mount the Remote and register the sidebar entry and main panel. */

import type { Context } from '@deepseek-ai/cordis'
import remote from '@deepseek-ai/dsh-sdd-workbench/remote'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { WorkbenchStore } from './store.ts'
import { WorkbenchIcon } from './WorkbenchIcon.tsx'
import { WorkbenchPage } from './WorkbenchPage.tsx'
import { en, NS, zh } from './locales.ts'

export type { WorkbenchInjected, WorkbenchPageProps } from './WorkbenchPage.tsx'
export type { CreateDraft, CreateOutcome, WorkbenchState, WriteOutcome } from './store.ts'
export type { SddWorkbenchKey } from './locales.ts'

const PANEL_ID = 'sdd-workbench' as MainPanelId

/** Services required to mount the Remote, its dictionaries, and its two slots. */
export const inject = ['remote', 'slots', 'locale', 'layout', 'uiSession']

/**
 * Mount the browser half.
 * @param ctx - browser plugin context.
 * @returns the disposer that withdraws the UI, then the Remote.
 */
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const unmountRemote = await ctx.remote.$mount(remote)
  const ui = ctx.inject(['remote.sddWorkbench', 'slots', 'locale', 'layout', 'uiSession'], (child) => {
    // The store reads `child.remote.sddWorkbench`, so it must live on a
    // context that declares the namespace in inject.
    const store = new WorkbenchStore(child)
    child.effect(() => () => { store.dispose() }, 'sdd-workbench: store')
    child.effect(() => child.locale.register(NS, { en, zh }), 'sdd-workbench: dictionaries')
    const t = child.locale.bind(NS)
    child.effect(function* () {
      yield child.slots.inject('sidebar.panellist', () => child.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 15,
        label: () => t('panel'),
        locale: NS,
      }, WorkbenchIcon))
      yield child.slots.inject('main', () => child.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
        inject: () => ({ workbench: store, mainSession: child.uiSession.adapter.current }),
      }, WorkbenchPage))
    }, 'sdd-workbench: slots')
  })
  try {
    await ui
  } catch (error) {
    await ui.dispose()
    await unmountRemote()
    throw error
  }
  return async () => {
    await ui.dispose()
    await unmountRemote()
  }
}
