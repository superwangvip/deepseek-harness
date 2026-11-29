/** Sidebar glyph for the SDD entry. */

import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'

/**
 * Render the workbench glyph at the sidebar's icon size.
 * @param props - sidebar runtime props, including the requested size.
 * @returns the inline SVG.
 */
export function WorkbenchIcon({ size }: PropsRuntime<'sidebar.panellist'>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6.25 3.75h11.5a1 1 0 0 1 1 1v14.5a1 1 0 0 1-1 1H6.25a1 1 0 0 1-1-1V4.75a1 1 0 0 1 1-1Z" />
      <path d="M9 8h6" />
      <path d="M9 11.5h6" />
      <path d="M9 15h3.5" />
      <path d="M17.75 9.25h2.5v8.5h-2.5" opacity=".55" />
    </svg>
  )
}
