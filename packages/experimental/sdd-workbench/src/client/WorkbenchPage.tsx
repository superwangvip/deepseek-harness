/** Main-panel root: workspace selection, the Feature list, and the detail column. */

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { RemoteEndpoint } from '@deepseek-ai/dsh-api-remote-access/client'
import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type {
  HostObservable, InjectFace, PropsLocale, PropsRuntime, StandardSourceBinding,
} from '@deepseek-ai/dsh-client-ui-slots'
import type { Phase } from '../phases.ts'
import type { CreateDraft } from './store.ts'
import { WorkbenchStore } from './store.ts'
import { useMainSessionId } from './useMainSession.ts'
import { FeatureList } from './FeatureList.tsx'
import { FeatureDetail } from './FeatureDetail.tsx'
import { DocumentView } from './DocumentView.tsx'
import { CreateFeatureDialog } from './CreateFeatureDialog.tsx'
import css from './Workbench.module.css'

/** Services injected into the main panel. */
export interface WorkbenchInjected {
  readonly workbench: WorkbenchStore
  readonly mainSession: HostObservable<StandardSourceBinding>
}

/** Props of the workbench main panel. */
export type WorkbenchPageProps =
  PropsRuntime<'main'>
  & InjectFace<WorkbenchInjected>
  & PropsLocale<'sddWorkbench'>

/**
 * Resolve the Workspace and render the panel for it.
 * @param props - framework Workspace hooks, injected store, and copy.
 * @returns the workbench page.
 */
export function WorkbenchPage(props: WorkbenchPageProps) {
  const { useWorkspaces, useWorkspaceAccess, workbench, mainSession, t } = props
  const workspaces = useWorkspaces(snapshot => snapshot.items)
  const mainSessionId = useMainSessionId(mainSession)
  const [explicit, setExplicit] = useState<string | undefined>(undefined)
  const resolved = useMemo(() => {
    const chosen = explicit === undefined
      ? undefined
      : workspaces.find(workspace => workspace.workspaceId === explicit)
    return chosen
      ?? (mainSessionId === undefined
        ? undefined
        : workspaces.find(workspace => workspace.sessionIds.some(id => String(id) === mainSessionId)))
      ?? workspaces[0]
  }, [explicit, workspaces, mainSessionId])

  if (resolved === undefined) {
    return (
      <div className={css.page}>
        <div className={css.empty}>
          <p className={css.emptyTitle}>{t('noWorkspace')}</p>
          <span>{t('noWorkspaceHint')}</span>
        </div>
      </div>
    )
  }

  return (
    <WorkbenchBody
      workspaceId={resolved.workspaceId}
      workspaceTitle={resolved.title}
      workspaces={workspaces.map(workspace => ({ id: workspace.workspaceId, title: workspace.title }))}
      onSelectWorkspace={setExplicit}
      workbench={workbench}
      useWorkspaceAccess={useWorkspaceAccess}
      t={t}
    />
  )
}

interface WorkspaceChoice {
  readonly id: string
  readonly title: string
}

function WorkbenchBody(props: {
  workspaceId: WorkspaceId
  workspaceTitle: string
  workspaces: readonly WorkspaceChoice[]
  onSelectWorkspace: (id: string) => void
  workbench: WorkbenchStore
  useWorkspaceAccess: (workspaceId: WorkspaceId, action: RemoteEndpoint) => boolean
  t: WorkbenchPageProps['t']
}) {
  const { workspaceId, workspaceTitle, workspaces, onSelectWorkspace, workbench, useWorkspaceAccess, t } = props
  const state = useSyncExternalStore(workbench.subscribe, workbench.getSnapshot, workbench.getSnapshot)
  const allowed = useWorkspaceAccess(workspaceId, 'sddWorkbench/follow')
  const [createOpen, setCreateOpen] = useState(false)

  useEffect(() => {
    workbench.selectWorkspace(allowed ? workspaceId : undefined)
  }, [allowed, workspaceId, workbench])

  useEffect(() => {
    const refresh = (): void => { if (allowed) workbench.refresh() }
    window.addEventListener('focus', refresh)
    return () => { window.removeEventListener('focus', refresh) }
  }, [allowed, workbench])

  if (!allowed) {
    return <div className={css.empty}><p className={css.emptyTitle}>{t('noAccess')}</p></div>
  }

  const frame = state.frame
  const readOnly = frame?.readOnly === true
  const canWrite = frame !== undefined && !readOnly
  const selected = frame?.features.find(feature => feature.id === state.selectedId)

  return (
    <div className={css.page}>
      <header className={css.header}>
        <h1 className={css.headerTitle}>{t('title')}</h1>
        <select
          className={css.workspaceSelect}
          value={workspaceId}
          aria-label={t('workspace')}
          title={workspaceTitle}
          onChange={(event) => { onSelectWorkspace(event.target.value) }}
        >
          {workspaces.map(workspace => (
            <option key={workspace.id} value={workspace.id}>{workspace.title}</option>
          ))}
        </select>
        <span className={css.headerSpacer} />
        <Button size="sm" onClick={() => { workbench.refresh() }} disabled={state.status === 'loading'}>
          {t('refresh')}
        </Button>
        <Button size="sm" variant="primary" disabled={!canWrite} onClick={() => { setCreateOpen(true) }}>
          {t('newFeature')}
        </Button>
      </header>

      {readOnly && <div className={css.notice}>{t('readOnly')}</div>}
      {state.status === 'error' && frame !== undefined && (
        <div className={`${css.notice} ${css.errorNotice}`}>
          {t('readFailed')}
          {state.error !== undefined ? ` — ${state.error}` : ''}
          {' '}
          <Button size="sm" onClick={() => { workbench.refresh() }}>{t('retry')}</Button>
        </div>
      )}
      {state.notice !== undefined && <NoticeLine notice={state.notice} t={t} />}
      {state.message !== undefined && <div className={`${css.notice} ${css.errorNotice}`}>{state.message}</div>}
      {state.conflict !== undefined && (
        <ConflictBanner
          conflict={state.conflict}
          t={t}
          onReload={() => { workbench.dismissConflict() }}
          onRetry={() => { void workbench.retryOutOfSync() }}
          onDismiss={() => { workbench.clearConflict() }}
        />
      )}

      {state.status === 'error' && frame === undefined
        ? (
          <div className={css.empty}>
            <p className={css.emptyTitle}>{t('readFailed')}</p>
            {state.error !== undefined && <span>{state.error}</span>}
            <Button size="sm" onClick={() => { workbench.refresh() }}>{t('retry')}</Button>
          </div>
        )
        : state.status === 'loading' && frame === undefined
          ? <div className={css.empty}><span>{t('loading')}</span></div>
          : (
            <div className={css.body}>
              {frame !== undefined && (
                <FeatureList
                  frame={frame}
                  query={state.query}
                  phaseFilter={state.phaseFilter}
                  selectedId={state.selectedId}
                  t={t}
                  onSelect={(featureId) => { workbench.selectFeature(featureId) }}
                  onQueryChange={(query) => { workbench.setQuery(query) }}
                  onPhaseFilterChange={(phase: Phase | undefined) => { workbench.setPhaseFilter(phase) }}
                  onClearFilters={() => {
                    workbench.setQuery('')
                    workbench.setPhaseFilter(undefined)
                  }}
                />
              )}
              <main className={css.content}>
                {state.document !== undefined
                  ? (
                    <DocumentView
                      artifactId={state.document.artifactId}
                      result={state.document.result}
                      t={t}
                      onBack={() => { workbench.closeDocument() }}
                    />
                  )
                  : selected !== undefined
                    ? (
                      <FeatureDetail
                        feature={selected}
                        readOnly={readOnly}
                        busy={state.busy}
                        resetToken={state.resetRevision}
                        t={t}
                        onOpenDocument={(artifactId) => { void workbench.openDocument(artifactId) }}
                        onSavePhase={phase => workbench.savePhase(phase)}
                        onSaveMeta={values => workbench.saveMeta(values)}
                        onRepair={() => workbench.repairIndex()}
                        onReload={() => { workbench.dismissConflict() }}
                      />
                    )
                    : (
                      <div className={css.empty}>
                        {frame === undefined
                          ? <span>{t('loading')}</span>
                          : !frame.specsExist
                            ? (
                              <>
                                <p className={css.emptyTitle}>{t('emptySpecs')}</p>
                                <span>{t('emptySpecsHint')}</span>
                              </>
                            )
                            : frame.features.length === 0
                              ? (
                                <>
                                  <p className={css.emptyTitle}>{t('noFeatures')}</p>
                                  <span>{t('noFeaturesHint')}</span>
                                </>
                              )
                              : <p className={css.emptyTitle}>{t('selectFeatureHint')}</p>}
                      </div>
                    )}
              </main>
            </div>
          )}

      <CreateFeatureDialog
        open={createOpen}
        readOnly={!canWrite}
        t={t}
        onClose={() => { setCreateOpen(false) }}
        onCreate={(draft: CreateDraft) => workbench.createFeature(draft)}
      />
    </div>
  )
}

function NoticeLine({ notice, t }: {
  notice: NonNullable<ReturnType<WorkbenchStore['getSnapshot']>['notice']>
  t: WorkbenchPageProps['t']
}) {
  const text = notice.kind === 'created'
    ? t('created', { id: notice.id, slug: notice.slug })
    : notice.kind === 'saved' ? t('saved') : t('repaired')
  return <div className={css.notice}>{text}</div>
}

function ConflictBanner(props: {
  conflict: 'stale' | 'index-out-of-sync' | 'locked'
  t: WorkbenchPageProps['t']
  onReload: () => void
  onRetry: () => void
  onDismiss: () => void
}) {
  const { conflict, t, onReload, onRetry, onDismiss } = props
  const text = conflict === 'stale' ? t('stale') : conflict === 'index-out-of-sync' ? t('outOfSyncWrite') : t('locked')
  return (
    <div className={css.banner}>
      <span className={css.bannerText}>{text}</span>
      {conflict === 'stale'
        ? <Button size="sm" onClick={onReload}>{t('reload')}</Button>
        : conflict === 'index-out-of-sync'
          ? <Button size="sm" onClick={onRetry}>{t('retry')}</Button>
          : <Button size="sm" onClick={onDismiss}>{t('retry')}</Button>}
    </div>
  )
}
