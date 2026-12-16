import { app } from 'electron'
import type { UpdateStatus } from '../../shared/updater/update-status-types'
import { focusedFullWindow } from '../window/app-window-registry'
import { sendToOtherFullWindows, sendToSenderWindow } from '../window/app-window-routing'

let deferred: UpdateStatus | undefined

function onFocus(): void {
  if (deferred) {
    sendStatus(deferred, true)
  }
}

export function sendStatus(status: UpdateStatus, manual: boolean): void {
  const custom = status.custom
  const target = manual ? focusedFullWindow() : null
  app.off('browser-window-focus', onFocus)
  deferred = undefined
  let sent = false
  if (manual && !target?.window.isFocused()) {
    deferred = status
    app.once('browser-window-focus', onFocus)
  } else if (target && custom) {
    sent = sendToSenderWindow(target.window.webContents, 'updater:status', {
      ...status,
      custom: { ...custom, manual, notify: ['current', 'ready', 'error'].includes(custom.phase) }
    })
  }
  sendToOtherFullWindows(sent ? target?.webContentsId : undefined, 'updater:status', status)
}
