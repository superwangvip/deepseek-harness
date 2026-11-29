/** Size, count, and timing bounds shared by the Host and its tests. */

/** Largest BRIEF the workbench parses. */
export const MAX_BRIEF_BYTES = 256 * 1024
/** Largest ROADMAP the workbench parses. */
export const MAX_ROADMAP_BYTES = 4 * 1024 * 1024
/** Largest document sent to the browser. */
export const MAX_DOCUMENT_BYTES = 1024 * 1024
/** Largest number of Feature directories shown. */
export const MAX_FEATURES = 1000
/** Largest Feature title accepted from the panel or Remote. */
export const MAX_TITLE_CHARS = 200
/** Largest one-line summary accepted from the panel or Remote. */
export const MAX_SUMMARY_CHARS = 1000
/** Largest optional background paragraph accepted at creation. */
export const MAX_BACKGROUND_CHARS = 20_000
/** Quiet period that merges one batch of filesystem events. */
export const WATCH_DEBOUNCE_MS = 150
/** Fallback rebuild cadence when a watcher cannot attach. */
export const POLL_INTERVAL_MS = 2000
/** Concurrent BRIEF reads per snapshot. */
export const READ_CONCURRENCY = 16
