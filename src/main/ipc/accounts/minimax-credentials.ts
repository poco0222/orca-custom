import { rejectRetiredProvider } from '../../providers/accounts/retired-provider'
import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import {
  clearMiniMaxApiKeyCredential,
  clearMiniMaxSessionCookieCredential,
  getMiniMaxCredentialsStatus
} from '../../minimax/minimax-credential-commands'
import type { RateLimitService } from '../../rate-limits/service/rate-limit-service'

export function registerMiniMaxCredentialsHandlers(
  rateLimits: RateLimitService | null,
  ipc: IpcHandleRegistrar = ipcMain
): void {
  ipc.handle('minimaxCredentials:getStatus', () => getMiniMaxCredentialsStatus())
  ipc.handle('minimaxCredentials:saveCookie', rejectRetiredProvider)
  ipc.handle('minimaxCredentials:clearCookie', () =>
    clearMiniMaxSessionCookieCredential(rateLimits)
  )
  ipc.handle('minimaxCredentials:saveApiKey', rejectRetiredProvider)
  ipc.handle('minimaxCredentials:clearApiKey', () => clearMiniMaxApiKeyCredential(rateLimits))
}
