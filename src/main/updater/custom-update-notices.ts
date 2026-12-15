import { app } from 'electron'
import type { UpdateStatus } from '../../shared/updater/update-status-types'
import { focusedFullWindow } from '../window/app-window-registry'
import { sendToOtherFullWindows, sendToSenderWindow } from '../window/app-window-routing'

type Custom = NonNullable<UpdateStatus['custom']>
const key = (custom: Custom) => [custom.phase, custom.version, custom.message].join('|')
let lastNotice: string | undefined
let deferred: UpdateStatus | undefined

export function rememberReady(custom: Custom): void {
  lastNotice = key(custom)
}

function onFocus(): void {
  if (deferred) {
    sendStatus(deferred, true, false)
  }
}

export function sendStatus(status: UpdateStatus, manual: boolean, automatic: boolean): void {
  const custom = status.custom
  const notify =
    custom &&
    !custom.quiet &&
    ['available', 'ready', 'error'].includes(custom.phase) &&
    (manual || (automatic && lastNotice !== key(custom)))
  // Keep only the latest manual result while the tray is the sole visible surface.
  manual ||= !!deferred && custom?.phase === 'building'
  const target = manual || notify ? focusedFullWindow() : null
  app.off('browser-window-focus', onFocus)
  deferred = undefined
  let sent = false
  if (manual && !target?.window.isFocused()) {
    deferred = status
    app.once('browser-window-focus', onFocus)
  } else if (target && custom) {
    sent = sendToSenderWindow(target.window.webContents, 'updater:status', {
      ...status,
      custom: { ...custom, manual, notify: notify || (manual && custom.phase === 'current') }
    })
    if (sent && notify) {
      rememberReady(custom)
    }
  }
  sendToOtherFullWindows(sent ? target?.webContentsId : undefined, 'updater:status', status)
}
