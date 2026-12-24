import { useState } from 'react'
import { toast } from 'sonner'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import type { RuntimeAccessGrant } from '../../../../../shared/remote-runtime/host-catalog/runtime-access-grants'
import { Button } from '../../ui/button'
import { RuntimeAccessGrantList } from './RuntimeAccessGrantList'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { EXISTING_ACCESS_SECTION_ID } from './existing-access-section-id'
import { OldDeviceAccessList } from './OldDeviceAccessList'
import { PublishedBotLinks } from './PublishedBotLinks'
import { RetiredCredentials } from './RetiredCredentials'
import {
  useOldDeviceAccess,
  useRuntimeAccessGrants,
  type OldDeviceAccess
} from './use-existing-access'

/**
 * Access given out earlier, to revoke. New access can't be made here, so links and old device records
 * show only while some are left or can't be read; bot links are read from Orca Cloud when asked for. Keys saved
 * for providers Orca no longer offers can be cleared here too.
 */
export function ExistingAccessSection(): React.JSX.Element {
  const t = useTranslate()
  const mountedRef = useMountedRef()
  const { entries: grants, reload, drop } = useRuntimeAccessGrants()
  const {
    entries: oldDevices,
    reload: reloadOldDevices,
    drop: dropOldDevice
  } = useOldDeviceAccess()
  const [revokingId, setRevokingId] = useState<string | null>(null)

  const revokeOldDevice = async ({ deviceId }: OldDeviceAccess): Promise<void> => {
    setRevokingId(deviceId)
    const result = await window.api.mobile.revokeDevice({ deviceId }).catch(() => null)
    if (result?.revoked || result?.alreadyRevoked) {
      dropOldDevice(deviceId)
      toast.success(t('auto.components.settings.MobilePane.2e3dd0bc29', 'Device revoked'))
    } else {
      toast.error(t('auto.components.settings.MobilePane.870e1b5ca5', 'Failed to revoke device'))
    }
    await reloadOldDevices()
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

  const loadFailed = oldDevices === null || grants === null
  const hasGrants = Boolean(grants?.length)
  const hasOldDevices = Boolean(oldDevices?.length)
  const visible = hasOldDevices || hasGrants || loadFailed

  return (
    // The anchor stays mounted so a pairing notice can scroll here before the lists load.
    <div data-settings-section={EXISTING_ACCESS_SECTION_ID} className="scroll-mt-8 space-y-6">
      {visible ? (
        <SettingsGroup bodyClassName="py-4">
          <div className="space-y-6">
            {grants && hasGrants ? (
              <RuntimeAccessGrantList
                grants={grants}
                revokingGrantId={revokingId}
                onRevoke={(grant) => void revokeGrant(grant)}
              />
            ) : null}
            {oldDevices && hasOldDevices ? (
              <OldDeviceAccessList
                devices={oldDevices}
                revokingDeviceId={revokingId}
                onRevoke={(device) => void revokeOldDevice(device)}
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
                    void reload()
                    void reloadOldDevices()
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
