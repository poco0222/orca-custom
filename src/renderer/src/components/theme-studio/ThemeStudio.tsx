import { useEffect, useRef } from 'react'
import type React from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { THEME_STUDIO_PANEL_ID, ThemeStudioPanel } from './ThemeStudioPanel'
import {
  closeThemeStudio,
  offersThemeStudio,
  toggleThemeStudio,
  useThemeStudioOpen
} from './theme-studio-open'

/** The color picker over the window's bottom-right corner. `corner` adds its dot, which sits in the
 *  status bar's end padding; while that bar is hidden, Settings carries the picker instead. */
export function ThemeStudio({ corner = true }: { corner?: boolean }): React.JSX.Element | null {
  const statusBarVisible = useAppStoreKey('statusBarVisible')
  return offersThemeStudio() && statusBarVisible === corner ? (
    <ThemeStudioHost corner={corner} />
  ) : null
}

function ThemeStudioHost({ corner }: { corner: boolean }): React.JSX.Element {
  const t = useTranslate()
  const open = useThemeStudioOpen((state) => state.opener !== null)
  const hostRef = useRef<HTMLDivElement>(null)
  useEffect(() => closeThemeStudio, [])
  const title = t('settings.appearance.studioTheme.title', 'Interface colors')
  return createPortal(
    // Why 48: over the floating workspace (45-46), under dialogs and menus (50+).
    <div id="theme-studio" ref={hostRef} style={{ zIndex: 48 }}>
      {open ? <ThemeStudioPanel hostRef={hostRef} title={title} /> : null}
      {corner ? (
        <button
          type="button"
          data-ts-trigger=""
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? THEME_STUDIO_PANEL_ID : undefined}
          aria-label={title}
          title={title}
          onClick={toggleThemeStudio}
        >
          <i aria-hidden />
        </button>
      ) : null}
    </div>,
    document.body
  )
}
