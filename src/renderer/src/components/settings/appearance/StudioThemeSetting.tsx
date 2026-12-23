import type React from 'react'
import { ThemeStudio } from '@/components/theme-studio/ThemeStudio'
import { toggleThemeStudio, useThemeStudioOpen } from '@/components/theme-studio/theme-studio-open'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../ui/button'
import { SettingsRow } from '../form-controls/SettingsFormControls'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { getStudioThemeEntries } from './appearance-studio-theme-search'

export function StudioThemeSetting({
  forceVisible
}: {
  forceVisible: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const open = useThemeStudioOpen((state) => state.opener !== null)
  const [entry] = getStudioThemeEntries()
  if (!entry) {
    return null
  }
  return (
    <SearchableSetting
      title={entry.title}
      description={entry.description}
      keywords={entry.keywords}
      forceVisible={forceVisible}
    >
      <SettingsRow
        label={entry.title}
        description={entry.description}
        control={
          <Button
            variant="outline"
            size="sm"
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={toggleThemeStudio}
          >
            {t('settings.appearance.studioTheme.choose', 'Choose colors')}
          </Button>
        }
      />
      <ThemeStudio corner={false} />
    </SearchableSetting>
  )
}
