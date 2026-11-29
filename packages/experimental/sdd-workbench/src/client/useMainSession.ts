/** Read the main Session identity from the renderer's current binding. */

import { useSyncExternalStore } from 'react'
import type { HostObservable, StandardSourceBinding } from '@deepseek-ai/dsh-client-ui-slots'

/**
 * The main Session id. A Session-scoped binding stores it as `key`; there is
 * no `sessionId` field on the binding.
 * @param observable - the layout's current main binding.
 * @returns the Session id, or undefined while none is selected.
 */
export function useMainSessionId(observable: HostObservable<StandardSourceBinding>): string | undefined {
  return useSyncExternalStore(
    listener => observable.subscribe(listener),
    () => observable.getSnapshot().key ?? undefined,
    () => observable.getSnapshot().key ?? undefined,
  )
}
