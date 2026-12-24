import { ipcRenderer } from 'electron'
import { subscribeToIpc } from '../subscribe-to-ipc'
import type { DesktopPairingNotification } from '../../../shared/remote-runtime/pairing/desktop-pairing-notification'
import type { PreloadApi } from '../../api-types'

export const mobileApi = {
  listDevices: (): Promise<{
    devices: {
      deviceId: string
      name: string
      pairedAt: number
      lastSeenAt: number
      usesLegacyEncryption?: boolean
      olderPairingMethod?: true
      keyFingerprint?: string
    }[]
  }> => ipcRenderer.invoke('mobile:listDevices'),

  revokeDevice: (args: { deviceId: string }): Promise<{ revoked: boolean }> =>
    ipcRenderer.invoke('mobile:revokeDevice', args),

  listRuntimeAccessGrants: () => ipcRenderer.invoke('mobile:listRuntimeAccessGrants'),

  revokeRuntimeAccess: (args: { deviceId: string }): Promise<{ revoked: boolean }> =>
    ipcRenderer.invoke('mobile:revokeRuntimeAccess', args),

  onDevicesChanged: (callback: () => void): (() => void) => {
    const listener = () => callback()
    return subscribeToIpc('mobile:devicesChanged', listener)
  },

  consumePendingPairingNotifications: (): Promise<DesktopPairingNotification[]> =>
    ipcRenderer.invoke('mobile:consumePendingPairingNotifications'),

  onPairingNotification: (callback: () => void): (() => void) => {
    const listener = () => callback()
    return subscribeToIpc('mobile:pairingNotification', listener)
  }
} satisfies PreloadApi['mobile']
