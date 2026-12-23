export type StudioFinish = 'glass' | 'ade'

export const STUDIO_PALETTES = [
  { id: 'noir', mode: 'dark' },
  { id: 'cashmere', mode: 'light' },
  { id: 'bordeaux', mode: 'dark' },
  { id: 'fjord', mode: 'dark' },
  { id: 'iris', mode: 'dark' },
  { id: 'amber', mode: 'dark' },
  { id: 'champagne', mode: 'light' },
  { id: 'terra', mode: 'dark' },
  { id: 'pine', mode: 'dark' },
  { id: 'matcha', mode: 'light' },
  { id: 'moon', mode: 'light' },
  { id: 'midnight', mode: 'dark' }
] as const

export type StudioPalette = (typeof STUDIO_PALETTES)[number]['id']

export type StudioThemeSettings = {
  studioFinish?: StudioFinish
  studioDark?: StudioPalette | null
  studioLight?: StudioPalette | null
}

function paletteForMode(value: unknown, mode: 'dark' | 'light'): StudioPalette | null {
  return (
    STUDIO_PALETTES.find((palette) => palette.mode === mode && palette.id === value)?.id ?? null
  )
}

export function normalizeStudioThemeSettings(input: StudioThemeSettings): StudioThemeSettings {
  const result: StudioThemeSettings = {}
  if ('studioFinish' in input) {
    const finish = input.studioFinish
    result.studioFinish = finish === 'glass' || finish === 'ade' ? finish : undefined
  }
  if ('studioDark' in input) {
    result.studioDark = paletteForMode(input.studioDark, 'dark')
  }
  if ('studioLight' in input) {
    result.studioLight = paletteForMode(input.studioLight, 'light')
  }
  return result
}
