import { isFullTrustUIRendererMainFrame } from './ui'
import { appWindows, isFullTrustWindowSender, senderIs } from '../window/app-window-registry'
import { sendToSenderWindow } from '../window/app-window-routing'
import { app, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import type { CustomCssSnapshot } from '../../shared/custom-css'
import { CustomCssService } from '../custom-css/custom-css-service'
import { getCustomBuildCustomCssPath } from '../custom-css/custom-css-profile-location'

export type CustomCssHandlerService = Pick<
  CustomCssService,
  'getSnapshot' | 'ensureFile' | 'dispose'
>

function canManageCss(event: IpcMainInvokeEvent): boolean {
  return isFullTrustWindowSender(event.sender) && isFullTrustUIRendererMainFrame(event)
}

function broadcastCustomCssChanged(snapshot: CustomCssSnapshot): void {
  for (const { window, trust, kind } of appWindows()) {
    if (trust === 'full' || kind === 'dashboard' || kind === 'space') {
      sendToSenderWindow(window.webContents, 'customCss:changed', snapshot)
    }
  }
}

export function createCustomCssService(): CustomCssService {
  return new CustomCssService({
    path: getCustomBuildCustomCssPath(),
    onChanged: broadcastCustomCssChanged
  })
}

export function registerCustomCssHandlers(
  service: CustomCssHandlerService = createCustomCssService()
): void {
  app.once('will-quit', () => service.dispose())

  ipcMain.handle('customCss:get', (event) => {
    const companion = senderIs(event.sender, 'dashboard') || senderIs(event.sender, 'space')
    if (
      !canManageCss(event) &&
      !(companion && event.senderFrame != null && event.senderFrame === event.sender.mainFrame)
    ) {
      throw new Error('Unexpected renderer')
    }
    return service.getSnapshot()
  })
  ipcMain.handle('customCss:openFile', async (event) => {
    if (!canManageCss(event)) {
      throw new Error('Unexpected renderer')
    }
    const snapshot = await service.ensureFile()
    if (!snapshot.exists || snapshot.error?.kind === 'unreadable') {
      throw new Error('Unsafe custom.css path')
    }
    const error = await shell.openPath(snapshot.path)
    if (error) {
      throw new Error(error)
    }
    return snapshot
  })
  ipcMain.handle('customCss:revealFile', async (event) => {
    if (!canManageCss(event)) {
      throw new Error('Unexpected renderer')
    }
    const snapshot = await service.ensureFile()
    if (!snapshot.exists || snapshot.error?.kind === 'unreadable') {
      throw new Error('Unsafe custom.css path')
    }
    shell.showItemInFolder(snapshot.path)
    return snapshot
  })
}
