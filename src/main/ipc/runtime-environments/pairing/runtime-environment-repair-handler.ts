import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../../lazy-ipc-handle-group'

export async function rejectStandalonePairing(): Promise<never> {
  throw new Error('Standalone server pairing is disabled in Orca Custom.')
}

export function registerRuntimeEnvironmentRepairHandler(
  _options: {
    getUserDataPath: () => string
    invalidateTransport: (environmentId: string) => Promise<void> | void
  },
  ipc: IpcHandleRegistrar = ipcMain
): void {
  ipc.handle('runtimeEnvironments:repairFromPairingCode', rejectStandalonePairing)
}
