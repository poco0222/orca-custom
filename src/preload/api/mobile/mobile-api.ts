import type { DesktopPairingNotification } from '../../../shared/remote-runtime/pairing/desktop-pairing-notification'
import type { RuntimeAccessGrant } from '../../../shared/remote-runtime/host-catalog/runtime-access-grants'

export type MobileApi = {
  listDevices: () => Promise<{
    devices: {
      deviceId: string
      name: string
      pairedAt: number
      lastSeenAt: number
      usesLegacyEncryption?: boolean
      olderPairingMethod?: true
      keyFingerprint?: string
    }[]
  }>
  revokeDevice: (args: {
    deviceId: string
  }) => Promise<{ revoked: boolean; alreadyRevoked?: boolean }>
  listRuntimeAccessGrants: () => Promise<{ grants: RuntimeAccessGrant[] }>
  revokeRuntimeAccess: (args: {
    deviceId: string
  }) => Promise<{ revoked: boolean; alreadyRevoked?: boolean }>
  onDevicesChanged: (callback: () => void) => () => void
  consumePendingPairingNotifications?: () => Promise<DesktopPairingNotification[]>
  /** Fires when a CLI-minted pairing offer is created or a newly paired device connects for the first time. */
  onPairingNotification?: (callback: () => void) => () => void
}
