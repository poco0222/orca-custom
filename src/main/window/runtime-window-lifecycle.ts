import type { BrowserWindow } from 'electron'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { registerSleepingMailAvailability } from './renderer-relays/sleeping-mail-window-relay'
import {
  clearProcessRuntimeNotifier,
  ensureProcessRuntimeNotifier
} from './runtime-notifier/process-runtime-notifier'
import { getRuntimeTrackedWindowSet } from './runtime-tracked-windows'
import { registerRendererDocumentNavigation } from './security/renderer-document-navigation'

let runtimeNotifierTokenCounter = 0
let activeRuntimeNotifierToken: number | null = null

export function registerRuntimeWindowLifecycle(
  mainWindow: BrowserWindow,
  runtime: OrcaRuntimeService
): void {
  const notifierToken = ++runtimeNotifierTokenCounter
  activeRuntimeNotifierToken = notifierToken
  const trackedWindows = getRuntimeTrackedWindowSet(runtime)
  const main = trackedWindows.bindMainWindow(mainWindow, {
    isActive: () => activeRuntimeNotifierToken === notifierToken,
    onAllClosed: () => {
      clearProcessRuntimeNotifier(runtime)
      activeRuntimeNotifierToken = null
    }
  })
  ensureProcessRuntimeNotifier(runtime, trackedWindows)

  const mainWebContents = mainWindow.webContents
  const rendererNotifications = main.notifications
  const releaseSleepingMailAvailability = registerSleepingMailAvailability(mainWindow, runtime)
  registerRendererDocumentNavigation(mainWebContents, () => {
    rendererNotifications.onMainFrameReloadStarted()
    runtime.withholdAgentList()
    const fence = runtime.markRendererReloading(mainWindow.id)
    return () => {
      if (fence && runtime.markRendererReloadCancelled(mainWindow.id, fence)) {
        rendererNotifications.onMainFrameReloadCancelled()
      }
      // The surviving document only re-sends on change.
      runtime.restoreAgentList()
    }
  })
  mainWebContents.on('did-finish-load', () => {
    rendererNotifications.onMainFrameLoadFinished()
    // Sleeping-mail changes sent while the page loaded were dropped.
    runtime.resendSleepingMailWorktrees()
  })
  mainWebContents.on('render-process-gone', () => {
    rendererNotifications.onRendererProcessGone()
    runtime.setAgentListPublication(null)
  })
  mainWindow.on('closed', () => {
    releaseSleepingMailAvailability()
    runtime.setAgentListPublication(null)
    rendererNotifications.close()
    runtime.markGraphUnavailable(mainWindow.id)
    trackedWindows.removeMainWindow(mainWindow.id)
  })
}
