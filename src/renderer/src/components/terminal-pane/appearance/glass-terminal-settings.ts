import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { DEFAULT_TERMINAL_THEME_DARK } from '../../../../../shared/terminal-themes/terminal-theme-defaults'

// Keep xterm's painted canvas and the title/split surface on the same palette.
// These are display defaults only. Never write them back to the user's settings.
export function glassTerminalSettings(
  settings: GlobalSettings,
  systemPrefersDark: boolean
): GlobalSettings {
  const dark = settings.theme === 'system' ? systemPrefersDark : settings.theme === 'dark'
  const theme = settings.pluginAppThemeDark
  if (!settings.customCssEnabled || !dark || (theme !== 'orca:iris' && theme !== 'orca:dusk')) {
    return settings
  }
  const colors = settings.terminalColorOverrides
  const background = theme === 'orca:dusk' ? '#201b21' : '#191c29'
  const useBackground =
    settings.terminalThemeDark === DEFAULT_TERMINAL_THEME_DARK && !colors?.background
  return {
    ...settings,
    terminalPaddingX: settings.terminalPaddingX ?? 12,
    terminalPaddingY: settings.terminalPaddingY ?? 8,
    terminalFontFamily:
      !settings.terminalFontFamily || settings.terminalFontFamily === 'SF Mono'
        ? 'JetBrains Mono, PingFang SC'
        : settings.terminalFontFamily,
    terminalColorOverrides: useBackground
      ? { ...colors, background, cursorAccent: colors?.cursorAccent ?? background }
      : colors
  }
}
