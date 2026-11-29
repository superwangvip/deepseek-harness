/** Grouped, searchable Feature list with keyboard selection. */

import { useMemo, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { PHASES } from '../phases.ts'
import type { Phase, RoadmapSection } from '../phases.ts'
import type { FeatureListFrame, FeatureRow } from '../types.ts'
import type { SddWorkbenchKey } from './locales.ts'
import { phaseKey, phaseText, sectionKey } from './presentation.ts'
import css from './Workbench.module.css'

/** Translate function supplied by the slot locale. */
export type Translate = (key: SddWorkbenchKey, params?: Record<string, string | number>) => string

/** Props of the list pane. */
export interface FeatureListProps {
  readonly frame: FeatureListFrame
  readonly query: string
  readonly phaseFilter: Phase | undefined
  readonly selectedId: string | undefined
  readonly t: Translate
  readonly onSelect: (featureId: string) => void
  readonly onQueryChange: (query: string) => void
  readonly onPhaseFilterChange: (phase: Phase | undefined) => void
  readonly onClearFilters: () => void
}

const SECTIONS: readonly RoadmapSection[] = ['planned', 'active', 'done', 'unlisted']

/**
 * Render the Feature list, grouped by ROADMAP section.
 * @param props - frame, filters, selection, and callbacks.
 * @returns the search, filters, and grouped rows.
 */
export function FeatureList(props: FeatureListProps) {
  const { frame, query, phaseFilter, selectedId, t, onSelect, onQueryChange, onPhaseFilterChange, onClearFilters } = props
  const search = query.trim().toLocaleLowerCase()
  const visible = useMemo(() => frame.features.filter((feature) => {
    if (phaseFilter !== undefined && feature.phase !== phaseFilter) return false
    if (search === '') return true
    return [feature.id, feature.title, feature.summary, feature.slug]
      .some(value => value.toLocaleLowerCase().includes(search))
  }), [frame.features, phaseFilter, search])
  const grouped = useMemo(() => SECTIONS.map(section => ({
    section,
    rows: visible.filter(feature => feature.section === section),
  })).filter(group => group.rows.length > 0), [visible])
  const flat = grouped.flatMap(group => group.rows)

  // Arrow keys both move focus and select (AC-14), so `aria-selected` always
  // follows the focused option in the listbox.
  const move = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]')]
    if (buttons.length === 0) return
    event.preventDefault()
    const current = buttons.findIndex(button => button === document.activeElement)
    const next = event.key === 'ArrowDown'
      ? Math.min(buttons.length - 1, Math.max(0, current + 1))
      : Math.max(0, current <= 0 ? 0 : current - 1)
    const target = buttons[next]
    target?.focus()
    const featureId = target?.dataset.featureId
    if (featureId !== undefined && featureId !== selectedId) onSelect(featureId)
  }

  return (
    <div className={css.listPane}>
      <div className={css.listTools}>
        <div className={css.searchRow}>
          <Input
            className={css.search ?? ''}
            value={query}
            placeholder={t('searchPlaceholder')}
            aria-label={t('searchPlaceholder')}
            onChange={(event) => { onQueryChange(event.target.value) }}
          />
          {(query !== '' || phaseFilter !== undefined) && (
            <Button size="sm" onClick={onClearFilters}>{t('clearFilters')}</Button>
          )}
        </div>
        <div className={css.filterRow} role="group" aria-label={t('phase')}>
          <FilterChip active={phaseFilter === undefined} label={t('all')} onClick={() => { onPhaseFilterChange(undefined) }} />
          {PHASES.map(phase => (
            <FilterChip
              key={phase}
              active={phaseFilter === phase}
              label={t(phaseKey(phase))}
              onClick={() => { onPhaseFilterChange(phaseFilter === phase ? undefined : phase) }}
            />
          ))}
        </div>
      </div>
      {flat.length === 0
        ? (
          <div className={css.empty}>
            <p className={css.emptyTitle}>{t('noMatches')}</p>
            <Button size="sm" onClick={onClearFilters}>{t('clearFilters')}</Button>
          </div>
        )
        : (
          <div className={css.list} role="listbox" aria-label={t('features')} onKeyDown={move}>
            {grouped.map(group => (
              <section key={group.section}>
                <div className={css.groupTitle}>
                  <span>{t(sectionKey(group.section))}</span>
                  <span>{group.rows.length}</span>
                </div>
                {group.rows.map(feature => (
                  <FeatureListRow
                    key={feature.id}
                    feature={feature}
                    selected={feature.id === selectedId}
                    t={t}
                    onSelect={() => { onSelect(feature.id) }}
                  />
                ))}
              </section>
            ))}
          </div>
        )}
    </div>
  )
}

function FilterChip({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" className={css.filterChip} aria-pressed={active} onClick={onClick}>{label}</button>
  )
}

function FeatureListRow({ feature, selected, t, onSelect }: {
  feature: FeatureRow
  selected: boolean
  t: Translate
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      className={css.row}
      data-feature-id={feature.id}
      onClick={onSelect}
    >
      <span className={css.rowTop}>
        <span className={css.rowId}>{feature.id}</span>
        <span className={css.rowTitle}>{feature.title}</span>
      </span>
      <span className={css.rowMeta}>
        <span className={css.badge}>{phaseText(feature.phase, feature.recognized, t)}</span>
        {feature.profile !== '' && <span>{feature.profile}</span>}
        {feature.priority !== '' && <span>{feature.priority}</span>}
        {feature.indexMismatch && (
          <span className={`${css.badge} ${css.warnBadge}`} title={t('indexOutOfSyncHint')}>{t('indexOutOfSync')}</span>
        )}
        {feature.problem !== undefined && <span className={`${css.badge} ${css.warnBadge}`}>{feature.problem}</span>}
      </span>
    </button>
  )
}
