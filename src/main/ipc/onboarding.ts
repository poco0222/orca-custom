import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from './lazy-ipc-handle-group'
import type { Store } from '../persistence/loading-store/store'
import type { ChatUiLaunchTipVariant } from '../../shared/feature-education/chat-ui-launch-tip-audience'
import { isChatUiLaunchTipDeferredForConsent } from '../telemetry/chat-ui-launch-tip-cohort'

export function registerOnboardingHandlers(store: Store, ipc: IpcHandleRegistrar = ipcMain): void {
  if (ipc === ipcMain) {
    ipcMain.removeHandler('onboarding:getChatUiLaunchTipVariant')
  }

  // 'none' skips the tip this launch without marking it seen, so it returns once consent resolves.
  ipc.handle('onboarding:getChatUiLaunchTipVariant', (): ChatUiLaunchTipVariant =>
    isChatUiLaunchTipDeferredForConsent() ? 'none' : store.getChatUiLaunchTipVariant()
  )
}
