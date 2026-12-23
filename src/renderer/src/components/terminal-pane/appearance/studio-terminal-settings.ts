import { resolveStudioTheme, type StudioSettings } from '@/app-shell/appearance/studio-theme'
import { resolveEffectiveTerminalAppearance } from '@/lib/terminal/appearance/terminal-theme'
import type { StudioPalette } from '../../../../../shared/settings/studio-theme'
import {
  DEFAULT_TERMINAL_THEME_DARK,
  DEFAULT_TERMINAL_THEME_LIGHT
} from '../../../../../shared/terminal-themes/terminal-theme-defaults'
import {
  selectTerminalTheme,
  type TerminalPaletteSettings
} from '../../../../../shared/terminal-themes/terminal-theme-selection'

// Same values as --studio-panel in assets/studio/palettes.css; xterm needs a literal color.
const TERMINAL_BACKGROUNDS: Record<StudioPalette, string> = {
  noir: '#141517',
  cashmere: '#f7f2eb',
  bordeaux: '#201116',
  fjord: '#0e1d28',
  iris: '#1a1723',
  amber: '#1d1810',
  champagne: '#faf6ea',
  terra: '#211814',
  pine: '#101e18',
  matcha: '#f3f7ed',
  moon: '#f5f7fa',
  midnight: '#0e1324'
}

/** Puts a default terminal on the studio's reading surface; a theme or background the user picked stays.
 *  Display only: never write the result back to settings. */
export function studioTerminalSettings<T extends TerminalPaletteSettings & StudioSettings>(
  settings: T,
  systemPrefersDark: boolean
): T {
  const { mode, useLightVariant, themeName } = selectTerminalTheme(settings, systemPrefersDark)
  const studio = resolveStudioTheme(settings, mode === 'dark')
  // Why: without a separate light theme the terminal stays dark, so a light surface would be unreadable.
  if (!studio || (mode === 'light' && !useLightVariant)) {
    return settings
  }
  const slot = useLightVariant ? 'terminalColorOverridesLight' : 'terminalColorOverrides'
  const colors = settings[slot]
  const defaultTheme = useLightVariant ? DEFAULT_TERMINAL_THEME_LIGHT : DEFAULT_TERMINAL_THEME_DARK
  if (themeName !== defaultTheme || colors?.background) {
    return settings
  }
  const background = TERMINAL_BACKGROUNDS[studio.palette]
  return {
    ...settings,
    [slot]: { ...colors, background, cursorAccent: colors?.cursorAccent ?? background }
  }
}

export function resolveStudioTerminalAppearance(
  settings: Parameters<typeof resolveEffectiveTerminalAppearance>[0] & StudioSettings,
  systemPrefersDark: boolean,
  forcedColors: Parameters<typeof resolveEffectiveTerminalAppearance>[2]
): ReturnType<typeof resolveEffectiveTerminalAppearance> {
  return resolveEffectiveTerminalAppearance(
    studioTerminalSettings(settings, systemPrefersDark),
    systemPrefersDark,
    forcedColors
  )
}
