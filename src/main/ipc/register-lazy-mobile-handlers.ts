import { ipcMain } from 'electron'
import type { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import type { DesktopPairingNotification } from '../../shared/remote-runtime/pairing/desktop-pairing-notification'
import { registerLazyIpcHandleGroup } from './lazy-ipc-handle-group'

const LAZY_MOBILE_CHANNELS = [
  'mobile:listDevices',
  'mobile:listRuntimeAccessGrants',
  'mobile:revokeDevice',
  'mobile:revokeRuntimeAccess'
] as const

export function registerLazyMobileHandlers(
  rpcServer: OrcaRuntimeRpcServer,
  dependencies: {
    consumePendingPairingNotifications: (webContentsId: number) => DesktopPairingNotification[]
  }
): void {
  ipcMain.handle('mobile:consumePendingPairingNotifications', (event) => {
    if (event.sender.isDestroyed() || event.sender.getType() !== 'window') {
      return []
    }
    return dependencies.consumePendingPairingNotifications(event.sender.id)
  })
  registerLazyIpcHandleGroup(LAZY_MOBILE_CHANNELS, async (ipc) => {
    const { registerMobileHandlers } = await import('./mobile')
    registerMobileHandlers(rpcServer, ipc)
  })
}
