import '../../../../../shared/orca-profiles/constants'
import { ORCA_BROWSER_BLANK_URL } from '../../../../../shared/browser/browser-blank-page'
import { normalizeBrowserNavigationUrl } from '../../../../../shared/browser/navigation/browser-url'
import { Button } from '../../ui/button'
import { InPlaceFeedbackLabel } from '../../feedback/InPlaceFeedbackLabel'
import { Input } from '../../ui/input'
import { Label } from '../../ui/label'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { getBrowserPaneSettingKeywords } from './browser-pane-search'
import { useState } from 'react'
import { useFieldError } from '@/components/ui/field-error'
import { useStatusAnnouncement } from '@/hooks/use-status-announcement'
import { useTranslate } from '@/i18n/use-translate'

type BrowserHomePageSettingProps = {
  value: string
  onChange: (value: string) => void
  onSave: (url: string | null) => void
}

export function BrowserHomePageSetting({
  value,
  onChange,
  onSave
}: BrowserHomePageSettingProps): React.JSX.Element {
  const t = useTranslate()
  const { announce, message, clear, statusRegion } = useStatusAnnouncement(1800)
  const [invalid, setInvalid] = useState(false)
  // Why: 316 silently ignored an invalid URL; say why Save did nothing, next to the field.
  const error = useFieldError(
    invalid &&
      t(
        'auto.components.browser.pane.BrowserPane.87eb75f7d2',
        'Enter a valid http(s) or localhost URL.'
      )
  )
  return (
    <SearchableSetting
      title={t('auto.components.settings.BrowserHomePageSetting.9b9df9fe19', 'Default home page')}
      description={t(
        'auto.components.settings.BrowserHomePageSetting.6a37540f4b',
        'URL opened when creating a new browser tab. Leave empty to open a blank tab.'
      )}
      keywords={getBrowserPaneSettingKeywords('homePage')}
      className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3"
    >
      <div className="min-w-0 grow basis-44 space-y-0.5">
        <Label>
          {t('auto.components.settings.BrowserHomePageSetting.9b9df9fe19', 'Default home page')}
        </Label>
        <p className="text-xs text-muted-foreground">
          {t(
            'auto.components.settings.BrowserHomePageSetting.6a37540f4b',
            'URL opened when creating a new browser tab. Leave empty to open a blank tab.'
          )}
        </p>
      </div>
      <div className="flex min-w-0 max-w-full flex-col items-end gap-1">
        <form
          className="flex min-w-0 max-w-full items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            const trimmed = value.trim()
            const normalized = trimmed ? normalizeBrowserNavigationUrl(trimmed) : null
            if (trimmed && (!normalized || normalized === ORCA_BROWSER_BLANK_URL)) {
              clear()
              setInvalid(true)
              return
            }
            setInvalid(false)
            onSave(normalized)
            announce(
              t('auto.components.settings.BrowserHomePageSetting.c6cbd1c105', 'Home page saved.')
            )
          }}
        >
          <Input
            {...error.props}
            value={value}
            onChange={(event) => {
              clear()
              setInvalid(false)
              onChange(event.target.value)
            }}
            placeholder={t(
              'auto.components.settings.BrowserHomePageSetting.37a30c5bfd',
              'https://google.com'
            )}
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            density="compact"
            className="w-52 min-w-0"
          />
          <Button type="submit" size="sm" variant="outline" className="h-7 text-xs">
            <InPlaceFeedbackLabel
              done={Boolean(message)}
              doneLabel={t('agentCliUpdate.saved', 'Saved')}
              muted
            >
              {t('auto.components.settings.BrowserHomePageSetting.d4ddcd0056', 'Save')}
            </InPlaceFeedbackLabel>
          </Button>
          {statusRegion}
        </form>
        {error.hint}
      </div>
    </SearchableSetting>
  )
}
