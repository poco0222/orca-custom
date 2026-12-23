import { offersThemeStudio } from '@/components/theme-studio/theme-studio-open'
import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import type { SettingsSearchEntry } from '../search/settings-search'
import { translateSearchKeyword } from '../search/settings-search-keywords'

const getStudioThemeEntryCatalog = createLocalizedCatalog((): SettingsSearchEntry[] => [
  {
    title: translate('settings.appearance.studioTheme.title', 'Interface colors'),
    description: translate(
      'settings.appearance.studioTheme.description',
      'A finish and a color for each mode, painted over the light and dark themes below.'
    ),
    keywords: [
      ...translateSearchKeyword('settings.appearance.studioTheme.finish.glass', 'Glass'),
      ...translateSearchKeyword('settings.appearance.studioTheme.finish.ade', 'Matte'),
      ...translateSearchKeyword('auto.components.settings.terminal.search.0ce176909a', 'theme')
    ]
  }
])

export function getStudioThemeEntries(): SettingsSearchEntry[] {
  return offersThemeStudio() ? getStudioThemeEntryCatalog() : []
}
