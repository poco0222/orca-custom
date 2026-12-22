import { rejectRetiredProvider } from '../../providers/accounts/retired-provider'
import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import {
  clearOpenCodeGoApiKey,
  hasOpenCodeGoApiKey
} from '../../opencode/accounts/opencode-go-api-key-store'
import type { Store } from '../../persistence/loading-store/store'

export function registerOpenCodeGoCredentialsHandlers(
  store: Pick<
    Store,
    'hasOpenCodeSessionCookie' | 'hasLegacyOpenCodeGoApiKey' | 'clearLegacyOpenCodeGoApiKey'
  >,
  ipc: IpcHandleRegistrar = ipcMain
): void {
  const status = async () => ({
    sessionCookieConfigured: store.hasOpenCodeSessionCookie(),
    apiKeyConfigured: store.hasLegacyOpenCodeGoApiKey() || (await hasOpenCodeGoApiKey())
  })
  ipc.handle('opencodeGoCredentials:getStatus', status)
  ipc.handle('opencodeGoCredentials:saveApiKey', rejectRetiredProvider)
  ipc.handle('opencodeGoCredentials:clearApiKey', async () => {
    await store.clearLegacyOpenCodeGoApiKey()
    await clearOpenCodeGoApiKey()
    return status()
  })
}
