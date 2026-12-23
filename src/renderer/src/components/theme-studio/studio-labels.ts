import type { StudioFinish, StudioPalette } from '../../../../shared/settings/studio-theme'
import type { Translate } from '@/i18n/use-translate'

export function studioPaletteName(id: StudioPalette, t: Translate): string {
  switch (id) {
    case 'noir':
      return t('settings.appearance.studioTheme.palette.noir', 'Noir')
    case 'cashmere':
      return t('settings.appearance.studioTheme.palette.cashmere', 'Cashmere')
    case 'bordeaux':
      return t('settings.appearance.studioTheme.palette.bordeaux', 'Bordeaux')
    case 'fjord':
      return t('settings.appearance.studioTheme.palette.fjord', 'Fjord')
    case 'iris':
      return t('settings.appearance.studioTheme.palette.iris', 'Mauve')
    case 'amber':
      return t('settings.appearance.studioTheme.palette.amber', 'Amber')
    case 'champagne':
      return t('settings.appearance.studioTheme.palette.champagne', 'Champagne')
    case 'terra':
      return t('settings.appearance.studioTheme.palette.terra', 'Terracotta')
    case 'pine':
      return t('settings.appearance.studioTheme.palette.pine', 'Pine')
    case 'matcha':
      return t('settings.appearance.studioTheme.palette.matcha', 'Matcha')
    case 'moon':
      return t('settings.appearance.studioTheme.palette.moon', 'Moon')
    case 'midnight':
      return t('settings.appearance.studioTheme.palette.midnight', 'Midnight')
  }
}

export function studioFinishName(id: StudioFinish, t: Translate): string {
  return id === 'glass'
    ? t('settings.appearance.studioTheme.finish.glass', 'Glass')
    : t('settings.appearance.studioTheme.finish.ade', 'Matte')
}
