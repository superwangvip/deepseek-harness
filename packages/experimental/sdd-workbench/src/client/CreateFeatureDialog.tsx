/** New-Feature form, keeping every field across a failed submission. */

import { useEffect, useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { MAX_BACKGROUND_CHARS, MAX_SUMMARY_CHARS, MAX_TITLE_CHARS } from '../limits.ts'
import { PRIORITIES, PROFILES } from '../options.ts'
import type { CreateDraft, CreateOutcome } from './store.ts'
import type { SddWorkbenchKey } from './locales.ts'
import type { Translate } from './FeatureList.tsx'
import css from './Workbench.module.css'

const EMPTY: CreateDraft = {
  title: '',
  slug: '',
  priority: 'P1',
  profile: 'standard',
  summary: '',
  background: '',
}

const SLUG = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/

/** Props of the creation dialog. */
export interface CreateFeatureDialogProps {
  readonly open: boolean
  readonly readOnly: boolean
  readonly t: Translate
  readonly onClose: () => void
  readonly onCreate: (draft: CreateDraft) => Promise<CreateOutcome>
}

/**
 * Render the creation form.
 * @param props - open state, copy, and the submission action.
 * @returns the modal.
 */
export function CreateFeatureDialog(props: CreateFeatureDialogProps) {
  const { open, readOnly, t, onClose, onCreate } = props
  const [draft, setDraft] = useState<CreateDraft>(EMPTY)
  const [slugTouched, setSlugTouched] = useState(false)
  const [working, setWorking] = useState(false)
  const [failure, setFailure] = useState<{ key: SddWorkbenchKey | undefined; reason: string | undefined } | undefined>(undefined)

  useEffect(() => {
    if (!open) return
    setDraft(EMPTY)
    setSlugTouched(false)
    setFailure(undefined)
    setWorking(false)
  }, [open])

  const set = <K extends keyof CreateDraft>(key: K, value: CreateDraft[K]): void => {
    setDraft(current => ({ ...current, [key]: value }))
  }

  const slugValid = SLUG.test(draft.slug) && draft.slug.length <= 64
  const textValid = draft.title.trim() !== '' && draft.title.trim().length <= MAX_TITLE_CHARS
    && draft.summary.trim() !== '' && draft.summary.trim().length <= MAX_SUMMARY_CHARS
    && draft.background.length <= MAX_BACKGROUND_CHARS
  const canSubmit = !working && !readOnly && textValid && slugValid

  const submit = async (): Promise<void> => {
    if (working) return
    if (!slugValid) {
      setFailure({ key: 'invalidSlug', reason: undefined })
      return
    }
    setWorking(true)
    setFailure(undefined)
    try {
      const outcome = await onCreate(draft)
      if (outcome.kind === 'created') {
        onClose()
        return
      }
      setFailure({ key: outcome.key, reason: outcome.reason })
    } finally {
      setWorking(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('createTitle')}
      closeLabel={t('cancel')}
      className={css.formDialog ?? ''}
      contentClassName={css.formDialogContent ?? ''}
      footer={(
        <>
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" disabled={!canSubmit} onClick={() => { void submit() }}>
            {working ? t('saving') : t('create')}
          </Button>
        </>
      )}
    >
      <div className={css.dialogBody}>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('titleLabel')}</span>
          <input
            className={css.fieldInput}
            value={draft.title}
            maxLength={MAX_TITLE_CHARS}
            disabled={readOnly || working}
            data-modal-autofocus
            onChange={(event) => {
              const title = event.target.value
              set('title', title)
              if (!slugTouched) set('slug', slugify(title))
            }}
          />
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('slugLabel')}</span>
          <input
            className={css.fieldInput}
            value={draft.slug}
            disabled={readOnly || working}
            aria-invalid={draft.slug !== '' && !slugValid}
            onChange={(event) => { setSlugTouched(true); set('slug', event.target.value) }}
          />
        </label>
        {draft.slug !== '' && !slugValid && <p className={css.fieldError}>{t('invalidSlug')}</p>}
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('priorityLabel')}</span>
          <select className={css.fieldSelect} value={draft.priority} disabled={readOnly || working}
            onChange={(event) => { set('priority', event.target.value) }}>
            {PRIORITIES.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('profileLabel')}</span>
          <select className={css.fieldSelect} value={draft.profile} disabled={readOnly || working}
            onChange={(event) => { set('profile', event.target.value) }}>
            {PROFILES.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('summaryFieldLabel')}</span>
          <textarea className={css.fieldTextarea} value={draft.summary} maxLength={MAX_SUMMARY_CHARS}
            disabled={readOnly || working}
            onChange={(event) => { set('summary', event.target.value) }} />
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('backgroundLabel')}</span>
          <textarea className={css.fieldTextarea} value={draft.background} maxLength={MAX_BACKGROUND_CHARS}
            disabled={readOnly || working}
            onChange={(event) => { set('background', event.target.value) }} />
        </label>
        {failure !== undefined && (
          <p className={css.fieldError}>
            {failure.key === undefined ? failure.reason ?? t('requestFailed') : t(failure.key)}
            {failure.key !== undefined && failure.reason !== undefined ? ` ${failure.reason}` : ''}
          </p>
        )}
      </div>
    </Modal>
  )
}

function slugify(title: string): string {
  return title
    .toLocaleLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
}
