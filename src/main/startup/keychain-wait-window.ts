import { BrowserWindow, nativeTheme, screen, session } from 'electron'
import { isWindowlessLaunch } from '../window/activation/foreground-activation-policy'
import {
  KEYCHAIN_WAIT_HEIGHT_SCRIPT,
  keychainWaitAction,
  keychainWaitPageUrl,
  keychainWaitStateScript,
  type KeychainWaitState
} from './keychain-wait-window-page'

// The app's 120% zoom is a saved setting, unreadable this early.
const ZOOM = 1.2
const WIDTH = Math.round(420 * ZOOM)
const HEIGHT = Math.round(188 * ZOOM)
const REVEAL_DEADLINE_MS = 2000

type KeychainWaitActions = { retry: () => void; quit: () => void }
type KeychainWaitWindow = { update: (state: KeychainWaitState) => void; dispose: () => void }

/** Lower part of the screen in use, clear of the centered macOS authorization prompt. */
function windowPosition(): { x: number; y: number } {
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  return {
    x: Math.round(workArea.x + (workArea.width - WIDTH) / 2),
    y: Math.round(workArea.y + (workArea.height - HEIGHT) * 0.8)
  }
}

function isolatedSession(): Electron.Session {
  const isolated = session.fromPartition('orca-keychain-wait', { cache: false })
  isolated.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  isolated.setPermissionCheckHandler(() => false)
  isolated.webRequest.onBeforeRequest(({ url }, callback) =>
    callback({ cancel: !url.startsWith('data:') })
  )
  return isolated
}

export function createKeychainWaitWindow(actions: KeychainWaitActions): KeychainWaitWindow {
  let state: KeychainWaitState = 'waiting'
  let loaded = false
  let disposed = false
  let recovered = false

  const window = new BrowserWindow({
    ...windowPosition(),
    width: WIDTH,
    height: HEIGHT,
    show: false,
    titleBarStyle: 'hiddenInset',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#171717' : '#ffffff',
    resizable: false,
    // A minimized window has no way back: Dock activation is held until startup finishes.
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    acceptFirstMouse: true,
    webPreferences: {
      session: isolatedSession(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
      spellcheck: false,
      zoomFactor: ZOOM
    }
  })
  const contents = window.webContents

  const isGone = (): boolean => disposed || window.isDestroyed()

  const reveal = (): void => {
    clearTimeout(revealDeadline)
    if (!isGone() && !window.isVisible() && !isWindowlessLaunch()) {
      window.showInactive()
    }
  }
  // Quit must stay reachable even if the page never loads.
  const revealDeadline = setTimeout(reveal, REVEAL_DEADLINE_MS)

  const render = async (): Promise<void> => {
    if (loaded && !isGone()) {
      await contents.executeJavaScript(keychainWaitStateScript(state)).catch(() => {})
    }
  }

  /** Longer languages need more lines than the default height holds. */
  const fitHeight = async (): Promise<void> => {
    const content: unknown = await contents.executeJavaScript(KEYCHAIN_WAIT_HEIGHT_SCRIPT)
    if (typeof content === 'number' && !isGone()) {
      window.setSize(WIDTH, Math.max(HEIGHT, Math.ceil(content * ZOOM)))
    }
  }

  const update = (next: KeychainWaitState): void => {
    state = next
    void render()
  }

  const run = (action: 'retry' | 'quit'): void => {
    if (isGone()) {
      return
    }
    if (action === 'quit') {
      actions.quit()
    } else if (state !== 'waiting') {
      // Lock first, so a second press cannot start another request.
      update('waiting')
      actions.retry()
    }
  }

  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event) => {
    event.preventDefault()
    const action = keychainWaitAction(event.url)
    if (action) {
      // Deferred: quitting destroys these contents, which is unsafe inside their own event.
      setImmediate(run, action)
    }
  })
  contents.on('did-finish-load', () => {
    loaded = true
    void render()
      .then(fitHeight)
      .catch(() => {})
      .then(reveal)
  })
  contents.on('render-process-gone', () => {
    loaded = false
    if (!isGone() && !recovered) {
      recovered = true
      setImmediate(load)
    }
  })
  window.on('closed', () => {
    clearTimeout(revealDeadline)
    if (!disposed) {
      disposed = true
      actions.quit()
    }
  })

  async function load(): Promise<void> {
    try {
      const url = await keychainWaitPageUrl()
      if (!isGone()) {
        await window.loadURL(url)
      }
    } catch {
      reveal()
    }
  }
  void load()

  return {
    update,
    dispose: () => {
      disposed = true
      clearTimeout(revealDeadline)
      if (!window.isDestroyed()) {
        window.destroy()
      }
    }
  }
}
