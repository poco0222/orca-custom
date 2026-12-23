import type React from 'react'
import { create } from 'zustand'
import { isCustomLocalDesktop } from '@/app-shell/platform/web-client-location'
import { isSecondaryAppWindow } from '@/lib/workspace/ownership/window-ownership-identity'

/** Open while `opener`, the control that gets focus back, is set. */
export const useThemeStudioOpen = create<{ opener: HTMLElement | null; byKeyboard: boolean }>(
  () => ({ opener: null, byKeyboard: false })
)

export function closeThemeStudio(): void {
  useThemeStudioOpen.setState({ opener: null })
}

export function toggleThemeStudio(event: React.MouseEvent<HTMLElement>): void {
  if (useThemeStudioOpen.getState().opener) {
    closeThemeStudio()
    return
  }
  useThemeStudioOpen.setState({ opener: event.currentTarget, byKeyboard: event.detail === 0 })
}

/** Orca Custom's main window only. */
export function offersThemeStudio(): boolean {
  return isCustomLocalDesktop() && !isSecondaryAppWindow()
}
