import { CUSTOM_BUILD } from '../../../shared/custom-build'
import { app, ipcMain } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import type {
  ReleaseBuildListResult,
  UpdateCheckOptions
} from '../../../shared/updater/update-status-types'
import { RELEASE_CHANNELS, type ReleaseChannel } from '../../../shared/updater/release-channel'
import { isFullTrustWindowSender } from '../../window/app-window-registry'
import { isFullTrustUIRenderer, isFullTrustUIRendererMainFrame } from '../../ipc/ui'
import { updaterErrorMessage } from './updater-coded-error'
import { updaterCodedMessage } from '../../../shared/updater/updater-failure-copy'
import { getLoadedUpdateStatus, loadUpdaterService } from '../updater-service-slot'
import { currentCustomDisplayVersion } from '../custom-display-version'
import { ensureAutoUpdaterConfigured } from './main-window-updater'

const UPDATER_IPC_CHANNELS = [
  'updater:getStatus',
  'updater:getVersion',
  'updater:getCustomDisplayVersion',
  'updater:check',
  'updater:download',
  'updater:quitAndInstall',
  'updater:cancelCustomUpdate',
  'updater:getInstallReadiness',
  'updater:dismissNudge',
  'updater:dismissAvailableUpdate',
  'updater:snoozeRequiredUpdate',
  'updater:getLinuxPackageInstallInstructions',
  'updater:showLinuxPackage',
  'updater:listBuilds'
] as const

export function registerUpdaterHandlers(): void {
  for (const channel of UPDATER_IPC_CHANNELS) {
    ipcMain.removeHandler(channel)
  }

  ipcMain.handle('updater:getStatus', () => getLoadedUpdateStatus())
  ipcMain.handle('updater:getVersion', () => app.getVersion())
  ipcMain.handle('updater:check', async (event, options?: UpdateCheckOptions) => {
    if (CUSTOM_BUILD) {
      assertTrustedUpdaterRecoverySender(event)
    }
    await ensureAutoUpdaterConfigured()
    return (await loadUpdaterService()).checkForUpdatesFromMenu(options)
  })
  ipcMain.handle('updater:download', async (event) => {
    if (CUSTOM_BUILD) {
      assertTrustedUpdaterRecoverySender(event)
    }
    await ensureAutoUpdaterConfigured()
    return (await loadUpdaterService()).downloadUpdate()
  })
  if (CUSTOM_BUILD) {
    ipcMain.handle('updater:getCustomDisplayVersion', () => currentCustomDisplayVersion())
    ipcMain.handle('updater:cancelCustomUpdate', async (event) => {
      const updater = await import('../custom-updater')
      assertTrustedUpdaterRecoverySender(event)
      updater.cancelCustomUpdate()
    })
  }
  ipcMain.handle('updater:quitAndInstall', async (event, candidate?: unknown) => {
    if (CUSTOM_BUILD) {
      const updater = await import('../custom-updater')
      assertTrustedUpdaterRecoverySender(event)
      return updater.installCustomUpdate(candidate, () => assertTrustedUpdaterRecoverySender(event))
    }
    return (await loadUpdaterService()).quitAndInstall()
  })
  ipcMain.handle('updater:getInstallReadiness', async (event, expectedVersion?: unknown) => {
    const version = typeof expectedVersion === 'string' ? expectedVersion : undefined
    if (CUSTOM_BUILD) {
      const updater = await import('../custom-updater')
      assertTrustedUpdaterRecoverySender(event)
      return updater.customReadiness(version)
    }
    return (await loadUpdaterService()).getInstallReadiness(version)
  })
  ipcMain.handle('updater:dismissNudge', async () => (await loadUpdaterService()).dismissNudge())
  ipcMain.handle('updater:dismissAvailableUpdate', async () =>
    (await loadUpdaterService()).dismissAvailableUpdate()
  )
  ipcMain.handle('updater:snoozeRequiredUpdate', async (event) => {
    assertTrustedUpdaterRecoverySender(event)
    return (await loadUpdaterService()).snoozeRequiredUpdate()
  })
  // Package paths/native reveal belong only to the current trusted main renderer; refuse guests, popouts and stale/utility windows.
  ipcMain.handle('updater:getLinuxPackageInstallInstructions', async (event) => {
    assertTrustedUpdaterRecoverySender(event)
    return (await loadUpdaterService()).getLinuxPackageInstallInstructions()
  })
  ipcMain.handle('updater:showLinuxPackage', async (event) => {
    assertTrustedUpdaterRecoverySender(event)
    return (await loadUpdaterService()).showLinuxPackage()
  })
  ipcMain.handle(
    'updater:listBuilds',
    async (
      _event,
      channel: ReleaseChannel,
      options?: { force?: boolean }
    ): Promise<ReleaseBuildListResult> => {
      if (!RELEASE_CHANNELS.includes(channel)) {
        return { ok: false, channel, ...updaterCodedMessage('unknownReleaseChannel', { channel }) }
      }
      try {
        return {
          ok: true,
          channel,
          builds: await (
            await loadUpdaterService()
          ).listAvailableReleaseBuilds(channel, { force: options?.force === true })
        }
      } catch (error) {
        // Return expected network/rate-limit failures as data for the build picker.
        return { ok: false, channel, ...updaterErrorMessage(error) }
      }
    }
  )
}

function assertTrustedUpdaterRecoverySender(event: IpcMainInvokeEvent): void {
  const trusted = CUSTOM_BUILD
    ? isFullTrustWindowSender(event.sender) && isFullTrustUIRendererMainFrame(event)
    : isFullTrustUIRenderer(event.sender)
  if (!trusted) {
    throw new Error('Unauthorized updater package recovery sender')
  }
}
