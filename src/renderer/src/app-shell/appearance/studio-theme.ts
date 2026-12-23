import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import {
  normalizeStudioThemeSettings,
  type StudioFinish,
  type StudioPalette
} from '../../../../shared/settings/studio-theme'
import { isCustomLocalDesktop } from '../platform/web-client-location'
import { applyDocumentTheme, resolveDocumentTheme } from './document-theme'

export type StudioTheme = { finish: StudioFinish; palette: StudioPalette }

export type StudioSettings = Pick<GlobalSettings, 'studioFinish' | 'studioDark' | 'studioLight'>
type StudioStartupChoice = StudioSettings & Pick<GlobalSettings, 'theme'>
type AppThemeSlots = Pick<GlobalSettings, 'pluginAppThemeDark' | 'pluginAppThemeLight'>

/** The studio theme for one mode; null keeps that mode's own app theme. */
export function resolveStudioTheme(
  settings: StudioSettings | null | undefined,
  dark: boolean
): StudioTheme | null {
  const palette = dark ? settings?.studioDark : settings?.studioLight
  return palette && isCustomLocalDesktop()
    ? { finish: settings?.studioFinish ?? 'glass', palette }
    : null
}

/** The app theme one mode paints. Studio colors sit on Iris; the saved slot is left alone. */
export function paintedAppThemeSlot(
  settings: (StudioSettings & AppThemeSlots) | null | undefined,
  dark: boolean
): AppThemeSlots['pluginAppThemeDark'] {
  return resolveStudioTheme(settings, dark)
    ? 'orca:iris'
    : dark
      ? settings?.pluginAppThemeDark
      : settings?.pluginAppThemeLight
}

export function applyStudioTheme(studio: StudioTheme | null): void {
  const { dataset } = document.documentElement
  if (studio) {
    dataset.studio = studio.finish
    dataset.palette = studio.palette
  } else {
    delete dataset.studio
    delete dataset.palette
  }
}

const STARTUP_CACHE_KEY = 'orca.studioTheme.lastApplied'

/** Saves the choice rather than the paint, so a launch after an OS light/dark switch opens right. */
export function cacheStudioTheme(choice: StudioStartupChoice | null): void {
  if (!choice || !isCustomLocalDesktop()) {
    return
  }
  try {
    if (choice.studioDark || choice.studioLight) {
      localStorage.setItem(STARTUP_CACHE_KEY, JSON.stringify(choice))
    } else {
      localStorage.removeItem(STARTUP_CACHE_KEY)
    }
  } catch {
    // Storage can be full or unavailable; the cache only prevents a startup flash.
  }
}

/** Paints a window's studio theme before React mounts; false when this mode has none. */
export function applyStartupStudioTheme(choice: StudioStartupChoice | null): boolean {
  const theme = choice?.theme ?? 'system'
  const studio = resolveStudioTheme(choice, resolveDocumentTheme(theme))
  if (!studio) {
    return false
  }
  applyDocumentTheme(theme, { disableTransitions: false })
  applyStudioTheme(studio)
  document.documentElement.dataset.glassTheme = 'orca:iris'
  return true
}

export function readCachedStudioTheme(): StudioStartupChoice | null {
  try {
    const cached = JSON.parse(localStorage.getItem(STARTUP_CACHE_KEY) ?? 'null')
    if (typeof cached !== 'object' || cached === null) {
      return null
    }
    const theme = cached.theme === 'dark' || cached.theme === 'light' ? cached.theme : 'system'
    return { theme, ...normalizeStudioThemeSettings(cached) }
  } catch {
    return null
  }
}
