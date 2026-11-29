/** Read-only artifact preview. */

import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { DocumentResult } from '../types.ts'
import type { Translate } from './FeatureList.tsx'
import css from './Workbench.module.css'

/** Props of the document preview. */
export interface DocumentViewProps {
  readonly artifactId: string
  readonly result: DocumentResult
  readonly t: Translate
  readonly onBack: () => void
}

/**
 * Render a document's path and text, or why it cannot be shown.
 * @param props - artifact id, read result, and the back action.
 * @returns the preview pane.
 */
export function DocumentView({ artifactId, result, t, onBack }: DocumentViewProps) {
  return (
    <>
      <div className={css.documentHeader}>
        <Button size="sm" onClick={onBack}>{t('back')}</Button>
        <span className={css.documentPath}>{result.path}</span>
        <span className={css.artifactPath}>{artifactId}</span>
      </div>
      {result.status === 'ok' && <pre className={css.documentText}>{result.text}</pre>}
      {result.status === 'not-found' && (
        <div className={css.empty}>
          <p className={css.emptyTitle}>{t('notCreated')}</p>
          <span>{result.path}</span>
        </div>
      )}
      {result.status === 'too-large' && (
        <div className={css.empty}>
          <p className={css.emptyTitle}>{t('tooLarge')}</p>
          <span>{formatBytes(result.bytes)}</span>
        </div>
      )}
    </>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}
