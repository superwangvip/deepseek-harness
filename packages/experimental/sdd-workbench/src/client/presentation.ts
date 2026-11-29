/** Phase and section text used by the panel. */

import type { Phase, RoadmapSection } from '../phases.ts'
import type { SddWorkbenchKey } from './locales.ts'

/**
 * Dictionary key for one recognized phase.
 * @param phase - recognized phase.
 * @returns the localized label key.
 */
export function phaseKey(phase: Phase): SddWorkbenchKey {
  switch (phase) {
    case 'draft': return 'phaseDraft'
    case 'ready': return 'phaseReady'
    case 'dev': return 'phaseDev'
    case 'review': return 'phaseReview'
    case 'done': return 'phaseDone'
  }
}

/**
 * Dictionary key for one section.
 * @param section - section, including `unlisted`.
 * @returns the localized heading key.
 */
export function sectionKey(section: RoadmapSection): SddWorkbenchKey {
  switch (section) {
    case 'planned': return 'planned'
    case 'active': return 'active'
    case 'done': return 'done'
    case 'unlisted': return 'unlisted'
  }
}

/**
 * Display label for a raw BRIEF phase, preserving unknown values verbatim.
 * @param phase - raw value.
 * @param recognized - whether the value is one of the five known phases.
 * @param label - phase dictionary lookup.
 * @returns the label shown in the list and detail.
 */
export function phaseText(
  phase: string,
  recognized: boolean,
  label: (key: SddWorkbenchKey) => string,
): string {
  if (!recognized) return phase === '' ? label('unset') : phase
  return label(phaseKey(phase as Phase))
}

/**
 * Localized artifact name, falling back to the registered id.
 * @param id - artifact id from the layout.
 * @param label - dictionary lookup.
 * @returns the display name.
 */
export function artifactLabel(id: string, label: (key: SddWorkbenchKey) => string): string {
  switch (id) {
    case 'prd': return label('artifactPrd')
    case 'design': return label('artifactDesign')
    case 'test-plan': return label('artifactTestPlan')
    case 'design-review': return label('artifactDesignReview')
    case 'code-review': return label('artifactCodeReview')
    default: return id
  }
}
