import { Loader2 } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { Button } from '../../ui/button'
import type { OldDeviceAccess } from './use-existing-access'

export function OldDeviceAccessList({
  devices,
  revokingDeviceId,
  onRevoke
}: {
  devices: readonly OldDeviceAccess[]
  revokingDeviceId: string | null
  onRevoke: (device: OldDeviceAccess) => void
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium">
        {t('components.settings.existingAccess.oldDevices.title', 'Old device access')}
      </h3>
      <div className="space-y-2">
        {devices.map((device) => (
          <div
            key={device.deviceId}
            className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="truncate text-sm font-medium">{device.name}</div>
              <div className="text-xs text-muted-foreground">
                {t('components.settings.existingAccess.oldDevices.paired', 'Paired {{value0}}', {
                  value0: new Date(device.pairedAt).toLocaleDateString(intlLocale)
                })}
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={revokingDeviceId !== null}
              onClick={() => onRevoke(device)}
              aria-label={t(
                'auto.components.settings.RuntimeAccessGrantList.6f6d5188ed',
                'Revoke {{value0}}',
                { value0: device.name }
              )}
            >
              {revokingDeviceId === device.deviceId ? <Loader2 className="animate-spin" /> : null}
              {t('auto.components.settings.RuntimeAccessGrantList.revoke', 'Revoke')}
            </Button>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {t(
          'components.settings.existingAccess.oldDevices.note',
          'These devices were paired with an earlier version and can no longer connect. Revoking removes their saved access.'
        )}
      </p>
    </div>
  )
}
