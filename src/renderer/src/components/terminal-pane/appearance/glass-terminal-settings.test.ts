import { expect, it } from 'vitest'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import { glassTerminalSettings } from './glass-terminal-settings'

const defaults = {
  ...getDefaultSettings('/demo'),
  theme: 'system' as const,
  customCssEnabled: true,
  pluginAppThemeDark: 'orca:iris' as const,
  terminalFontFamily: 'SF Mono'
}

it('matches the active dark glass surface without changing stored preferences', () => {
  expect(glassTerminalSettings(defaults, true)).toMatchObject({
    terminalColorOverrides: { background: '#191c29', cursorAccent: '#191c29' },
    terminalPaddingX: 12,
    terminalPaddingY: 8,
    terminalFontFamily: 'JetBrains Mono, PingFang SC'
  })
  expect(
    glassTerminalSettings({ ...defaults, pluginAppThemeDark: 'orca:dusk' }, true)
      .terminalColorOverrides?.background
  ).toBe('#201b21')
  expect(glassTerminalSettings(defaults, false)).toBe(defaults)
  expect(defaults.terminalFontFamily).toBe('SF Mono')
})

it('leaves custom palettes, spacing and fonts alone', () => {
  const custom = {
    ...defaults,
    terminalPaddingX: 0,
    terminalPaddingY: 1,
    terminalFontFamily: 'Menlo',
    terminalColorOverrides: { background: '#232323' }
  }
  expect(glassTerminalSettings(custom, true)).toEqual(custom)
  const disabled = { ...defaults, customCssEnabled: false }
  expect(glassTerminalSettings(disabled, true)).toBe(disabled)
})
