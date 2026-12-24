import type { PreloadApi } from '../../../../../preload/api-types'
import { noopUnsubscribe } from '../web-storage'

/** A browser client neither lists nor revokes the server's access; that stays with the server's own window. */
export function createWebMobileApi(): Partial<PreloadApi> {
  return {
    mobile: {
      listDevices: () => Promise.resolve({ devices: [] }),
      revokeDevice: () => Promise.resolve({ revoked: false }),
      listRuntimeAccessGrants: () => Promise.resolve({ grants: [] }),
      revokeRuntimeAccess: () => Promise.resolve({ revoked: false }),
      onDevicesChanged: () => noopUnsubscribe,
      consumePendingPairingNotifications: () => Promise.resolve([]),
      onPairingNotification: () => noopUnsubscribe
    }
  }
}
