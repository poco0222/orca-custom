import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import type { RuntimeAccessGrant } from '../../../../../shared/remote-runtime/host-catalog/runtime-access-grants'
import {
  getPairedMobileDevicesSnapshot,
  replacePairedMobileDevices,
  usePairedMobileDevices,
  type PairedMobileDevice
} from '../../mobile/paired-mobile-devices'
import { Button } from '../../ui/button'
import { RuntimeAccessGrantList } from './RuntimeAccessGrantList'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { EXISTING_ACCESS_SECTION_ID } from './existing-access-section-id'
import { PairedPhoneList } from './PairedPhoneList'
import { PublishedBotLinks } from './PublishedBotLinks'
import { RetiredCredentials } from './RetiredCredentials'
import { useRuntimeAccessGrants } from './use-runtime-access-grants'

/** False when the phone may still have access. */
async function revokePhoneAccess(
  deviceId: string,
  refreshPhones: (options: { force: true }) => Promise<unknown>
): Promise<boolean> {
  try {
    const result = await window.api.mobile.revokeDevice({ deviceId })
    if (!result.revoked && !result.alreadyRevoked) {
      return false
    }
  } catch {
    return false
  }
  try {
    // Re-read, as another phone may have changed meanwhile.
    await refreshPhones({ force: true })
  } catch (error) {
    console.error('mobile.listDevices failed after revoke', error)
    replacePairedMobileDevices(
      getPairedMobileDevicesSnapshot().filter((entry) => entry.deviceId !== deviceId)
    )
  }
  return true
}

/**
 * Access given out earlier, to revoke. New access can't be made here, so phones and links show only
 * while some are left or can't be read; bot links are read from Orca Cloud when asked for. Keys saved
 * for providers Orca no longer offers can be cleared here too.
 */
export function ExistingAccessSection(): React.JSX.Element {
  const t = useTranslate()
  const mountedRef = useMountedRef()
  const phones = usePairedMobileDevices({ refreshOnMount: false })
  const { grants, reload, drop } = useRuntimeAccessGrants()
  const [revokingId, setRevokingId] = useState<string | null>(null)

  const refreshPhones = phones.refresh
  useEffect(() => {
    // Phones may have changed since the shared list was last read.
    void refreshPhones({ force: true }).catch(() => {})
  }, [refreshPhones])

  const revokePhone = async (device: PairedMobileDevice): Promise<void> => {
    setRevokingId(device.deviceId)
    if (await revokePhoneAccess(device.deviceId, refreshPhones)) {
      toast.success(t('auto.components.settings.MobilePane.2e3dd0bc29', 'Device revoked'))
    } else {
      toast.error(t('auto.components.settings.MobilePane.870e1b5ca5', 'Failed to revoke device'))
    }
    if (mountedRef.current) {
      setRevokingId(null)
    }
  }

  const revokeGrant = async (grant: RuntimeAccessGrant): Promise<void> => {
    setRevokingId(grant.deviceId)
    try {
      const result = await window.api.mobile.revokeRuntimeAccess({ deviceId: grant.deviceId })
      if (result.revoked) {
        drop(grant.deviceId)
        toast.success(
          t(
            'auto.components.settings.RuntimePairingUrlGenerator.9f8e037c4a',
            'Shared access revoked.'
          )
        )
      } else {
        toast.error(
          t(
            'auto.components.settings.RuntimePairingUrlGenerator.d797f516b1',
            'Shared access was already revoked.'
          )
        )
      }
      await reload()
    } catch (error) {
      toast.error(
        readIpcErrorDetail(error) ??
          t(
            'auto.components.settings.RuntimePairingUrlGenerator.e8d83f2b0f',
            'Failed to revoke shared access.'
          )
      )
    }
    if (mountedRef.current) {
      setRevokingId(null)
    }
  }

  const loadFailed = phones.error || grants === null
  const hasGrants = Boolean(grants?.length)
  const visible = phones.hasPairedDevice || hasGrants || loadFailed

  return (
    // The anchor stays mounted so a pairing notice can scroll here before the lists load.
    <div data-settings-section={EXISTING_ACCESS_SECTION_ID} className="scroll-mt-8 space-y-6">
      {visible ? (
        <SettingsGroup bodyClassName="py-4">
          <div className="space-y-6">
            {phones.hasPairedDevice ? (
              <PairedPhoneList
                devices={phones.devices}
                revokingDeviceId={revokingId}
                onRevoke={(device) => void revokePhone(device)}
              />
            ) : null}
            {grants && hasGrants ? (
              <RuntimeAccessGrantList
                grants={grants}
                revokingGrantId={revokingId}
                onRevoke={(grant) => void revokeGrant(grant)}
              />
            ) : null}
            {loadFailed ? (
              <div className="flex items-center justify-between gap-2">
                <p role="status" className="text-xs text-muted-foreground">
                  {t(
                    'auto.components.settings.RuntimePairingUrlGenerator.1b4e0bbcc5',
                    'Failed to load shared access grants.'
                  )}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    void refreshPhones({ force: true }).catch(() => {})
                    void reload()
                  }}
                >
                  {t('auto.components.settings.serverList.retry', 'Retry')}
                </Button>
              </div>
            ) : null}
          </div>
        </SettingsGroup>
      ) : null}
      <PublishedBotLinks />
      <RetiredCredentials />
    </div>
  )
}
