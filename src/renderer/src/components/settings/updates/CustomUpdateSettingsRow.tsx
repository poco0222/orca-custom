import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useTranslate } from '@/i18n/use-translate'
import { resolveAutomaticUpdateMode } from '../../../../../shared/updater/automatic-update-mode'
import { SettingsRow } from '../form-controls/SettingsFormControls'
import { Button } from '../../ui/button'
import { getAutomaticUpdateModeDescription } from './automatic-updates-copy'
import {
  cancelCustomUpdate,
  checkCustomUpdate,
  customStageStep,
  customUpdateKey,
  customUpdateTarget,
  customUpdateText,
  prepareCustomUpdate,
  readCustomUpdate,
  restartToCustomUpdate,
  useCustomUpdateUi
} from '../../maintenance/custom-update/custom-update-model'

export function CustomUpdateSettingsRow({
  appVersion
}: {
  appVersion: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const custom = useAppStoreKey('updateStatus', readCustomUpdate)
  const mode = useAppStoreKey('settings', resolveAutomaticUpdateMode)
  const ui = useCustomUpdateUi()
  const phase = custom?.phase
  const working = phase === 'checking' || phase === 'building' || phase === 'installing'
  const target = customUpdateTarget(custom)
  const refusal = ui.refusal?.key === customUpdateKey(custom) ? ui.refusal.text : null
  const step = phase === 'building' ? customStageStep(custom?.stage) : ''
  return (
    <SettingsRow
      label={['Orca Custom', appVersion].filter(Boolean).join(' ')}
      description={
        <span aria-live="polite" className="flex flex-col gap-0.5">
          <span>
            {customUpdateText(custom, t) || getAutomaticUpdateModeDescription(mode, t)}
            {step && <span className="ms-1.5 tabular-nums text-muted-foreground/80">{step}</span>}
          </span>
          {refusal && <span className="text-status-warning-text">{refusal}</span>}
        </span>
      }
      control={
        <div className="flex gap-2">
          {phase === 'building' && (
            <Button size="sm" variant="outline" onClick={cancelCustomUpdate}>
              {t('settings.customUpdate.cancel', 'Cancel')}
            </Button>
          )}
          {phase === 'available' && (
            <Button size="sm" variant="outline" onClick={prepareCustomUpdate}>
              {t('settings.customUpdate.prepare', 'Prepare')}
            </Button>
          )}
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
              {t(
                'auto.components.settings.GeneralUpdateSettingsSection.6d27bd46e3',
                'Check for updates'
              )}
            </Button>
          )}
        </div>
      }
    />
  )
}
