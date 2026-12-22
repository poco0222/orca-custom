import type { CustomDisplayVersion } from '../../../../../shared/updater/update-status-types'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useTranslate } from '@/i18n/use-translate'
import { SettingsRow } from '../form-controls/SettingsFormControls'
import { Button } from '../../ui/button'
import {
  checkCustomUpdate,
  customUpdateKey,
  customUpdateTarget,
  customUpdateText,
  readCustomUpdate,
  restartToCustomUpdate,
  useCustomUpdateUi
} from '../../maintenance/custom-update/custom-update-model'

export function CustomUpdateSettingsRow({
  appVersion,
  displayVersion
}: {
  appVersion: string | null
  displayVersion?: CustomDisplayVersion | null
}): React.JSX.Element {
  const t = useTranslate()
  const custom = useAppStoreKey('updateStatus', readCustomUpdate)
  const ui = useCustomUpdateUi()
  const phase = custom?.phase
  const working = phase === 'checking' || phase === 'installing'
  const target = customUpdateTarget(custom)
  const refusal = ui.refusal?.key === customUpdateKey(custom) ? ui.refusal.text : null
  return (
    <SettingsRow
      label={['Orca Custom', displayVersion?.display ?? appVersion].filter(Boolean).join(' ')}
      description={
        <span aria-live="polite" className="flex flex-col gap-0.5">
          {displayVersion && (
            <span>
              {t(
                'settings.customUpdate.basis',
                'Current version, based on official Orca {{version}}',
                { version: displayVersion.base }
              )}
            </span>
          )}
          <span>
            {customUpdateText(custom, t) ||
              t(
                'settings.customUpdate.idle',
                'Installs an update package prepared on this Mac. You choose when to restart.'
              )}
          </span>
          {refusal && <span className="text-status-warning-text">{refusal}</span>}
        </span>
      }
      control={
        <div className="flex gap-2">
          {target ? (
            <Button
              size="sm"
              disabled={ui.restarting}
              onClick={() => restartToCustomUpdate(custom, t)}
            >
              {t('settings.customUpdate.restart', 'Restart and update')}
            </Button>
          ) : (
            <Button size="sm" variant="outline" disabled={working} onClick={checkCustomUpdate}>
              {t('settings.customUpdate.check', 'Check local package')}
            </Button>
          )}
        </div>
      }
    />
  )
}
