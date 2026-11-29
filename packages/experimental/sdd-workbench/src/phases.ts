/** Recognized Feature phases and the ROADMAP section each one belongs to. */

export const PHASES = ['draft', 'ready', 'dev', 'review', 'done'] as const

/** One recognized BRIEF Phase value. */
export type Phase = typeof PHASES[number]

/** Sections managed by the workbench; `unlisted` covers rows absent from ROADMAP. */
export type RoadmapSection = 'planned' | 'active' | 'done' | 'unlisted'

const PHASE_SET: ReadonlySet<string> = new Set(PHASES)

/**
 * Whether a raw BRIEF Phase is one this workbench may write.
 * @param value - raw metadata value.
 * @returns whether the value is a recognized phase.
 */
export function isPhase(value: string | undefined): value is Phase {
  return value !== undefined && PHASE_SET.has(value)
}

/**
 * Map a recognized phase to its ROADMAP section (BR-03).
 * @param phase - recognized phase.
 * @returns the section heading the phase belongs to.
 */
export function sectionOf(phase: Phase): Exclude<RoadmapSection, 'unlisted'> {
  switch (phase) {
    case 'draft':
    case 'ready': return 'planned'
    case 'dev':
    case 'review': return 'active'
    case 'done': return 'done'
  }
}

/**
 * Map a managed section back to a phase for display-only fallbacks.
 * @param section - managed section.
 * @returns a phase that belongs to that section.
 */
export function phaseOf(section: Exclude<RoadmapSection, 'unlisted'>): Phase {
  switch (section) {
    case 'planned': return 'draft'
    case 'active': return 'dev'
    case 'done': return 'done'
  }
}
