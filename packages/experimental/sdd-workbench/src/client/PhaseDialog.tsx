/** Confirmation for one phase transition. */

import { useEffect, useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { PHASES, sectionOf } from '../phases.ts'
import type { Phase } from '../phases.ts'
import type { WriteOutcome } from './store.ts'
import { phaseKey, phaseText, sectionKey } from './presentation.ts'
import type { Translate } from './FeatureList.tsx'
import css from './Workbench.module.css'

/** Props of the phase confirmation dialog. */
export interface PhaseDialogProps {
  readonly open: boolean
  readonly current: string
  readonly recognized: boolean
  readonly readOnly: boolean
  readonly t: Translate
  readonly onClose: () => void
  readonly onConfirm: (phase: Phase) => Promise<WriteOutcome>
  readonly onReload?: () => void
  readonly onRepair?: () => Promise<WriteOutcome>
}

/**
 * Render the phase picker and confirm the transition.
 * @param props - current phase, copy, and write actions.
 * @returns the modal.
 */
export function PhaseDialog(props: PhaseDialogProps) {
  const { open, current, recognized, readOnly, t, onClose, onConfirm, onReload, onRepair } = props
  const initial = recognized && PHASES.includes(current as Phase) ? current as Phase : 'draft'
  const [target, setTarget] = useState<Phase>(initial)
  const [outcome, setOutcome] = useState<WriteOutcome | undefined>(undefined)
  const [working, setWorking] = useState(false)

  useEffect(() => {
    if (!open) return
    setTarget(initial)
    setOutcome(undefined)
  }, [open, initial])

  const submit = async (phase: Phase): Promise<void> => {
    setWorking(true)
    try {
      const result = await onConfirm(phase)
      setOutcome(result)
      if (result.kind === 'applied') onClose()
    } finally {
      setWorking(false)
    }
  }

  const retry = async (): Promise<void> => {
    if (outcome?.kind === 'out-of-sync' && onRepair !== undefined) {
      setWorking(true)
      try {
        const result = await onRepair()
        setOutcome(result)
        if (result.kind === 'applied') onClose()
      } finally {
        setWorking(false)
      }
      return
    }
    await submit(target)
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('phase')}
      closeLabel={t('cancel')}
      footer={(
        <>
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" disabled={readOnly || working || target === current} onClick={() => { void submit(target) }}>
            {working ? t('saving') : t('save')}
          </Button>
        </>
      )}
    >
      <div className={css.dialogBody}>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('phase')}</span>
          <select className={css.fieldSelect} value={target} disabled={readOnly || working}
            onChange={(event) => { setTarget(event.target.value as Phase) }}>
            {PHASES.map(phase => <option key={phase} value={phase}>{t(phaseKey(phase))}</option>)}
          </select>
        </label>
        <p className={css.dialogHint}>
          {t('phaseConfirm', {
            from: phaseText(current, recognized, t),
            to: t(phaseKey(target)),
            section: t(sectionKey(sectionOf(target))),
          })}
        </p>
        {outcome?.kind === 'stale' && (
          <>
            <p className={css.fieldError}>{t('stale')}</p>
            <Button size="sm" onClick={() => { onReload?.() }}>{t('reload')}</Button>
          </>
        )}
        {outcome?.kind === 'out-of-sync' && (
          <>
            <p className={css.fieldError}>{t('outOfSyncWrite')}</p>
            <Button size="sm" disabled={working} onClick={() => { void retry() }}>{t('retry')}</Button>
          </>
        )}
        {outcome?.kind === 'locked' && (
          <>
            <p className={css.fieldError}>{t('locked')}</p>
            <Button size="sm" disabled={working} onClick={() => { void retry() }}>{t('retry')}</Button>
          </>
        )}
        {outcome?.kind === 'failed' && <p className={css.fieldError}>{outcome.reason}</p>}
      </div>
    </Modal>
  )
}
