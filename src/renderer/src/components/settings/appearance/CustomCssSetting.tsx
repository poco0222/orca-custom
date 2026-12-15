import { useEffect, useState } from 'react'
import type React from 'react'
import { ExternalLink, FolderOpen } from 'lucide-react'
import { CUSTOM_CSS_MAX_BYTES, type CustomCssFileError } from '../../../../../shared/custom-css'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { Button } from '../../ui/button'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { getCustomCssEntries } from './appearance-custom-css-search'

type CustomCssSettingProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}

function describeFileError(error: CustomCssFileError, t: Translate): string {
  if (error.kind === 'too-large') {
    return t(
      'settings.appearance.customCss.tooLarge',
      'custom.css is larger than {{limit}} KB and was not loaded.',
      { limit: CUSTOM_CSS_MAX_BYTES / 1024 }
    )
  }
  return t(
    'settings.appearance.customCss.unreadable',
    'custom.css could not be read: {{message}}',
    {
      message: error.message
    }
  )
}

function useCustomCssFileError(enabled: boolean): CustomCssFileError | null {
  const [error, setError] = useState<CustomCssFileError | null>(null)
  useEffect(() => {
    if (!enabled || isWebClientLocation()) {
      setError(null)
      return
    }
    let disposed = false
    const update = (snapshot: { error: CustomCssFileError | null } | undefined): void => {
      if (!disposed && snapshot) {
        setError(snapshot.error)
      }
    }
    let receivedChange = false
    const offChanged = window.api.customCss.onChanged((snapshot) => {
      receivedChange = true
      update(snapshot)
    })
    void Promise.resolve(window.api.customCss.get())
      .then((snapshot) => {
        if (!receivedChange) {
          update(snapshot)
        }
      })
      .catch(() => undefined)
    return () => {
      disposed = true
      offChanged()
    }
  }, [enabled])
  return error
}

function runFileAction(action: () => Promise<unknown>, label: string): void {
  void action().catch((error: unknown) => console.error(`Failed to ${label} custom.css:`, error))
}

export function CustomCssSetting({
  settings,
  updateSettings
}: CustomCssSettingProps): React.JSX.Element | null {
  const t = useTranslate()
  const [entry] = getCustomCssEntries()
  const enabled = !!entry && settings.customCssEnabled === true
  const fileError = useCustomCssFileError(enabled)
  if (!entry) {
    return null
  }
  const title = t('settings.appearance.customCss.title', 'Custom CSS')

  return (
    <SearchableSetting
      title={title}
      description={entry?.description}
      keywords={entry?.keywords ?? []}
    >
      <SettingsSwitchRow
        label={title}
        // Why: the file location and live reload aren't discoverable from the toggle.
        description={t(
          'settings.appearance.customCss.description',
          "Load custom.css from this build's profile folder on top of the built-in theme. Changes apply as soon as you save the file."
        )}
        checked={enabled}
        onChange={() => updateSettings({ customCssEnabled: !enabled })}
      />
      {enabled ? (
        <div className="flex gap-2 pb-3">
          <Button
            variant="outline"
            size="xs"
            onClick={() => runFileAction(() => window.api.customCss.openFile(), 'open')}
          >
            <ExternalLink className="size-3.5" />
            {t('settings.appearance.customCss.openFile', 'Open custom.css')}
          </Button>
          <Button
            variant="outline"
            size="xs"
            onClick={() => runFileAction(() => window.api.customCss.revealFile(), 'reveal')}
          >
            <FolderOpen className="size-3.5" />
            {t('settings.appearance.customCss.revealFile', 'Reveal in File Manager')}
          </Button>
        </div>
      ) : null}
      {enabled && fileError ? (
        <p className="pb-3 text-xs text-destructive">{describeFileError(fileError, t)}</p>
      ) : null}
    </SearchableSetting>
  )
}
