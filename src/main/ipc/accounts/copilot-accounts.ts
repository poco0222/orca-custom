import { rejectRetiredProvider } from '../../providers/accounts/retired-provider'
import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'

export function registerCopilotAccountHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
  ipc.handle('copilotAccounts:getStatus', rejectRetiredProvider)
}
