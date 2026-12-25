import { app } from 'electron'
import { CUSTOM_BUILD } from '../../shared/custom-build'
import { setSecretStore } from '../../shared/secure-storage/secret-store'
import { enableCustomMacKeychain, unlockCustomMacKeychain } from '../host/custom-mac-keychain'
import { ElectronSecretStore } from '../host/electron-secret-store'
import { isOrcadSidecarLaunch } from '../window/activation/foreground-activation-policy'
import { waitForCustomMacKeychain } from './custom-mac-keychain-startup'
import { createKeychainWaitWindow } from './keychain-wait-window'
import { releaseStartupAdmission } from './main-process-preflight-failure'
import { mainProcessState as state } from './main-process-state'

export function installStartupSecretStore(): void {
  state.requiresCustomMacKeychain =
    CUSTOM_BUILD &&
    process.platform === 'darwin' &&
    app.isPackaged &&
    !state.isServeMode &&
    !isOrcadSidecarLaunch()
  if (state.requiresCustomMacKeychain) {
    enableCustomMacKeychain()
  }
  setSecretStore(new ElectronSecretStore())
}

export function startKeychainAuthorization(onActivate: () => void): Promise<boolean> | null {
  if (!state.requiresCustomMacKeychain) {
    return null
  }
  return waitForCustomMacKeychain({
    readSeal: async () => {
      const { readExistingSealedKey } = await import('../mcp-servers/mcp-server-set-key-secret')
      return readExistingSealedKey()
    },
    unlock: unlockCustomMacKeychain,
    createWindow: createKeychainWaitWindow,
    onActivate,
    onQuit: () => {
      state.isQuitting = true
      releaseStartupAdmission()
    }
  })
}
