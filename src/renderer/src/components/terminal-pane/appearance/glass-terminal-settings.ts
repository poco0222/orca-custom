import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { studioTerminalSettings } from './studio-terminal-settings'
import { DEFAULT_TERMINAL_THEME_DARK } from '../../../../../shared/terminal-themes/terminal-theme-defaults'

// Keep xterm's painted canvas and the title/split surface on the same palette.
// These are display defaults only. Never write them back to the user's settings.
export function glassTerminalSettings(
  settings: GlobalSettings,
  systemPrefersDark: boolean
): GlobalSettings {
  const dark = settings.theme === 'system' ? systemPrefersDark : settings.theme === 'dark'
  const theme = settings.pluginAppThemeDark
  // Why the saved slot below: a studio theme changes colors only, never the terminal's font or grid.
  const painted = studioTerminalSettings(settings, systemPrefersDark)
  if (!settings.customCssEnabled || !dark || (theme !== 'orca:iris' && theme !== 'orca:dusk')) {
    return painted
  }
  const colors = settings.terminalColorOverrides
  const background = theme === 'orca:dusk' ? '#201b21' : '#191c29'
  const useBackground =
    painted === settings &&
    settings.terminalThemeDark === DEFAULT_TERMINAL_THEME_DARK &&
    !colors?.background
  return {
    ...painted,
    terminalPaddingX: settings.terminalPaddingX ?? 12,
    terminalPaddingY: settings.terminalPaddingY ?? 8,
    terminalFontFamily:
      !settings.terminalFontFamily || settings.terminalFontFamily === 'SF Mono'
        ? 'JetBrains Mono, PingFang SC'
        : settings.terminalFontFamily,
    terminalColorOverrides: useBackground
      ? { ...colors, background, cursorAccent: colors?.cursorAccent ?? background }
      : painted.terminalColorOverrides
  }
}
