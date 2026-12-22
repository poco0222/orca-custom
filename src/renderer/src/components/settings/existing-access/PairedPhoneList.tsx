import { Loader2 } from 'lucide-react'
import { Button } from '../../ui/button'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { PairedMobileDevice } from '../../mobile/paired-mobile-devices'
import { LegacyEncryptionNotice } from '../legacy-encryption-notice'

export function PairedPhoneList({
  devices,
  revokingDeviceId,
  onRevoke
}: {
  devices: readonly PairedMobileDevice[]
  revokingDeviceId: string | null
  onRevoke: (device: PairedMobileDevice) => void
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium">
        {t('auto.components.settings.MobilePane.5f539ff331', 'Paired devices')}
      </h3>
      <div className="space-y-2">
        {devices.map((device) => {
          const isRevoking = revokingDeviceId === device.deviceId
          return (
            <div
              key={device.deviceId}
              className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="truncate text-sm font-medium">{device.name}</div>
                <div className="text-xs text-muted-foreground">
                  {t('auto.components.settings.MobilePane.254a6d09e4', 'Paired')}{' '}
                  {new Date(device.pairedAt).toLocaleDateString(intlLocale)}
                  {device.keyFingerprint ? (
                    <span className="ml-2 font-mono text-[11px]">{device.keyFingerprint}</span>
                  ) : null}
                </div>
                {device.usesLegacyEncryption ? (
                  <LegacyEncryptionNotice
                    message={t(
                      'auto.components.settings.MobilePane.legacyEncryption',
                      'Uses older encryption. Update the Orca app on this device.'
                    )}
                  />
                ) : null}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={revokingDeviceId !== null}
                onClick={() => onRevoke(device)}
                aria-label={t('auto.components.mobile.MobileHero.34f878d04f', 'Revoke {{value0}}', {
                  value0: device.name
                })}
              >
                {isRevoking ? <Loader2 className="animate-spin" /> : null}
                {t('auto.components.settings.RuntimeAccessGrantList.revoke', 'Revoke')}
              </Button>
            </div>
          )
        })}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {t(
          'auto.components.settings.MobilePane.3939fd062c',
          'Revoking a device disconnects it immediately.'
        )}
      </p>
    </div>
  )
}
