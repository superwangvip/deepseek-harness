/** One Feature's metadata, artifacts, phase action, and inline metadata editor. */

import { useEffect, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { MAX_SUMMARY_CHARS, MAX_TITLE_CHARS } from '../limits.ts'
import { PRIORITIES, PROFILES } from '../options.ts'
import type { Phase } from '../phases.ts'
import type { FeatureRow } from '../types.ts'
import type { WriteOutcome } from './store.ts'
import { artifactLabel, phaseText, sectionKey } from './presentation.ts'
import type { Translate } from './FeatureList.tsx'
import { PhaseDialog } from './PhaseDialog.tsx'
import css from './Workbench.module.css'

/** Props of the detail pane. */
export interface FeatureDetailProps {
  readonly feature: FeatureRow
  readonly readOnly: boolean
  readonly busy: boolean
  readonly resetToken: number
  readonly t: Translate
  readonly onOpenDocument: (artifactId: string) => void
  readonly onSavePhase: (phase: Phase) => Promise<WriteOutcome>
  readonly onSaveMeta: (values: { title?: string; priority?: string; summary?: string }) => Promise<WriteOutcome>
  readonly onRepair: () => Promise<WriteOutcome>
  readonly onReload: () => void
}

/**
 * Render the selected Feature.
 * @param props - Feature snapshot and actions.
 * @returns the detail pane.
 */
export function FeatureDetail(props: FeatureDetailProps) {
  const { feature, readOnly, busy, resetToken, t, onOpenDocument, onSavePhase, onSaveMeta, onRepair, onReload } = props
  const [phaseOpen, setPhaseOpen] = useState(false)
  const [title, setTitle] = useState(feature.title)
  const [priority, setPriority] = useState(feature.priority)
  const [summary, setSummary] = useState(feature.summary)
  const [dirty, setDirty] = useState(false)
  const [failure, setFailure] = useState<string | undefined>(undefined)
  const [repairing, setRepairing] = useState(false)

  // Only an explicit reload or a different Feature discards the local draft.
  useEffect(() => {
    setTitle(feature.title)
    setPriority(feature.priority)
    setSummary(feature.summary)
    setFailure(undefined)
    setDirty(false)
  }, [feature.id, resetToken])

  // A clean editor follows external values; a dirty one keeps the user's draft.
  useEffect(() => {
    if (dirty) return
    setTitle(feature.title)
    setPriority(feature.priority)
    setSummary(feature.summary)
  }, [dirty, feature.title, feature.priority, feature.summary])

  const save = async (): Promise<void> => {
    setFailure(undefined)
    const outcome = await onSaveMeta({ title, priority, summary })
    if (outcome.kind === 'failed') {
      setFailure(outcome.reason)
      return
    }
    if (outcome.kind === 'applied' || outcome.kind === 'out-of-sync') setDirty(false)
  }
  const repair = async (): Promise<void> => {
    setRepairing(true)
    try {
      const outcome = await onRepair()
      if (outcome.kind === 'failed') setFailure(outcome.reason)
    } finally {
      setRepairing(false)
    }
  }

  return (
    <div className={css.detail}>
      <div className={css.detailHeader}>
        <h2 className={css.detailTitle}>{feature.title}</h2>
        <span className={css.rowId}>{feature.id}</span>
      </div>
      <div className={css.rowMeta}>
        <span className={css.badge}>{phaseText(feature.phase, feature.recognized, t)}</span>
        <span className={css.badge}>{feature.profile || '—'}</span>
        <span className={css.badge}>{feature.priority || '—'}</span>
        <span className={css.badge}>{t(sectionKey(feature.section))}</span>
        {feature.indexMismatch && (
          <span className={`${css.badge} ${css.warnBadge}`} title={t('indexOutOfSyncHint')}>{t('indexOutOfSync')}</span>
        )}
      </div>
      {!feature.recognized && feature.phase !== '' && (
        <p className={css.fieldError}>{t('phaseUnknown')}</p>
      )}
      {feature.problem !== undefined && <p className={css.fieldError}>{feature.problem}</p>}
      {feature.indexMismatch && (
        <div className={css.banner}>
          <span className={css.bannerText}>{t('indexOutOfSyncHint')}</span>
          <Button
            size="sm"
            disabled={readOnly || repairing || !feature.recognized}
            onClick={() => { void repair() }}
          >
            {t('fixIndex')}
          </Button>
        </div>
      )}

      <div className={css.metaGrid}>
        <MetaItem label={t('phase')} value={phaseText(feature.phase, feature.recognized, t)} />
        <MetaItem label={t('profile')} value={feature.profile || '—'} />
        <MetaItem label={t('priority')} value={feature.priority || '—'} />
        <MetaItem label={t('summary')} value={feature.summary || t('noSummary')} />
      </div>

      <section>
        <h3 className={css.sectionTitle}>{t('artifacts')}</h3>
        <div className={css.artifactList}>
          {feature.artifacts.map(artifact => (
            <button
              key={artifact.id}
              type="button"
              className={css.artifact}
              disabled={!artifact.exists}
              onClick={() => { onOpenDocument(artifact.id) }}
            >
              <span>{artifactLabel(artifact.id, t)}</span>
              <span className={css.artifactPath}>{artifact.path}</span>
              <span className={css.headerSpacer} />
              <span className={css.artifactPath}>{artifact.exists ? `${artifact.bytes ?? 0} B` : t('notCreated')}</span>
            </button>
          ))}
        </div>
      </section>

      <section className={css.formGrid}>
        <h3 className={css.sectionTitle}>{t('edit')}</h3>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('titleLabel')}</span>
          <input
            className={css.fieldInput}
            value={title}
            maxLength={MAX_TITLE_CHARS}
            disabled={readOnly}
            onChange={(event) => {
              setTitle(event.target.value)
              setDirty(true)
            }}
          />
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('priorityLabel')}</span>
          <select
            className={css.fieldSelect}
            value={priority}
            disabled={readOnly}
            onChange={(event) => {
              setPriority(event.target.value)
              setDirty(true)
            }}
          >
            {PRIORITIES.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('profileLabel')}</span>
          <select className={css.fieldSelect} value={feature.profile} disabled>
            {feature.profile === '' && <option value="">—</option>}
            {PROFILES.map(value => <option key={value} value={value}>{value}</option>)}
            {feature.profile !== '' && !PROFILES.includes(feature.profile as typeof PROFILES[number]) && (
              <option value={feature.profile}>{feature.profile}</option>
            )}
          </select>
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('summaryLabel')}</span>
          <textarea
            className={css.fieldTextarea}
            value={summary}
            maxLength={MAX_SUMMARY_CHARS}
            disabled={readOnly}
            onChange={(event) => {
              setSummary(event.target.value)
              setDirty(true)
            }}
          />
        </label>
        <div className={css.actions}>
          <Button
            variant="primary"
            disabled={readOnly || busy || title.trim() === ''}
            onClick={() => { void save() }}
          >
            {busy ? t('saving') : t('save')}
          </Button>
          <Button
            disabled={readOnly || busy || !feature.recognized}
            onClick={() => { setPhaseOpen(true) }}
          >
            {t('phase')}
          </Button>
        </div>
        {failure !== undefined && <p className={css.fieldError}>{failure}</p>}
      </section>

      <PhaseDialog
        open={phaseOpen}
        current={feature.phase}
        recognized={feature.recognized}
        readOnly={readOnly}
        t={t}
        onClose={() => { setPhaseOpen(false) }}
        onReload={onReload}
        onRepair={onRepair}
        onConfirm={async (phase) => {
          const outcome = await onSavePhase(phase)
          if (outcome.kind === 'applied') setPhaseOpen(false)
          return outcome
        }}
      />
    </div>
  )
}

function MetaItem({ label, value }: { label: string; value: string }) {
  return (
    <div className={css.metaItem}>
      <div className={css.metaLabel}>{label}</div>
      <div className={css.metaValue}>{value}</div>
    </div>
  )
}
