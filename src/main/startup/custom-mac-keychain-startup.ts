import { app, dialog } from 'electron'
import { argvRequestsBackgroundOpen } from '../../shared/app-lifecycle/launch/background-open-argv'
import {
  applyBackgroundActivationPolicy,
  isBackgroundLaunch
} from '../window/activation/foreground-activation-policy'
import type { unlockCustomMacKeychain } from '../host/custom-mac-keychain'
import type { createKeychainWaitWindow } from './keychain-wait-window'

type StartupOptions = {
  readSeal: () => Promise<Buffer>
  unlock: typeof unlockCustomMacKeychain
  createWindow: typeof createKeychainWaitWindow
  onQuit: () => void
  onActivate: () => void
}

const backgroundAccessFailure =
  '后台启动时无法访问钥匙串。请在前台打开 Orca，必要时解锁登录钥匙串。'

const failures = {
  unreadable: '无法读取已有的加密文件。请检查文件和访问权限后再打开 Orca。',
  missing: '钥匙串中找不到原来的 Orca 密钥。请恢复原有密钥后再打开 Orca。',
  'invalid-seal': '无法验证已有的加密数据。请确认钥匙串和数据文件来自同一份备份。',
  failed: '无法访问钥匙串。请检查登录钥匙串后再打开 Orca。',
  denied: backgroundAccessFailure,
  locked: backgroundAccessFailure
}

// Own quit handling before ready, while no business services or profile writers exist.
export function waitForCustomMacKeychain(options: StartupOptions): Promise<boolean> {
  const interactive = !isBackgroundLaunch() && !argvRequestsBackgroundOpen(process.argv)
  return new Promise((resolve) => {
    let finished = false
    let waitingForRetry = false
    let window: ReturnType<typeof createKeychainWaitWindow> | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let sealed: Buffer
    // Closing the temporary window must not trigger Electron's default last-window quit.
    const keepAlive = (): void => {}
    function finish(ready: boolean): void {
      if (finished) {
        return
      }
      finished = true
      clearTimeout(timer)
      app.off('before-quit', cancel)
      app.off('activate', options.onActivate)
      try {
        window?.dispose()
      } catch {
        console.warn('[startup] Could not close the Keychain window')
      }
      app.off('window-all-closed', keepAlive)
      if (!ready) {
        options.onQuit()
      }
      resolve(ready)
    }
    function cancel(): void {
      finish(false)
    }
    function quit(): void {
      if (!finished) {
        app.quit()
      }
    }
    function fail(reason: keyof typeof failures): void {
      if (finished) {
        return
      }
      clearTimeout(timer)
      const message = failures[reason]
      console.error('[startup]', message)
      try {
        if (interactive) {
          dialog.showErrorBox('Orca 无法启动', message)
        }
      } catch {
        console.warn('[startup] Could not display the Keychain error')
      } finally {
        quit()
      }
    }
    function retry(): void {
      if (!finished && waitingForRetry) {
        waitingForRetry = false
        void attempt()
      }
    }
    function present(state: 'waiting' | 'denied' | 'locked'): void {
      if (finished) {
        return
      }
      try {
        window ??= options.createWindow({ retry, quit })
        window.update(state)
      } catch {
        fail('failed')
      }
    }
    async function attempt(): Promise<void> {
      try {
        window?.update('waiting')
        const result = await options.unlock(sealed, { interactive })
        clearTimeout(timer)
        if (finished) {
          return
        }
        if (result === 'ready') {
          finish(true)
        } else if (interactive && (result === 'denied' || result === 'locked')) {
          waitingForRetry = true
          present(result)
        } else {
          fail(result)
        }
      } catch {
        fail('failed')
      }
    }
    if (interactive) {
      app.on('activate', options.onActivate)
    }
    app.on('window-all-closed', keepAlive)
    app.once('before-quit', cancel)
    void app.whenReady().then(async () => {
      if (finished) {
        return
      }
      if (interactive) {
        timer = setTimeout(() => present('waiting'), 1000)
      } else {
        applyBackgroundActivationPolicy()
      }
      try {
        sealed = await options.readSeal()
      } catch {
        fail('unreadable')
        return
      }
      if (!finished) {
        await attempt()
      }
    })
  })
}
