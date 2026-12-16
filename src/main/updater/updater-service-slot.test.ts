import { expect, it, vi } from 'vitest'

const build = vi.hoisted(() => ({ custom: true, finish: vi.fn(), stop: vi.fn() }))
vi.mock('../../shared/custom-build', () => ({
  get CUSTOM_BUILD() {
    return build.custom
  }
}))
vi.mock('electron', () => ({ app: {} }))
vi.mock('./custom-install', () => ({
  isCustomUpdateQuit: () => true,
  finishCustomQuit: build.finish
}))
vi.mock('./custom-command', () => ({ stopCommands: build.stop }))
vi.mock('./custom-update-notices', () => ({}))
vi.mock('../window/app-window-routing', () => ({}))
vi.mock('../orca-profiles/cloud-auth/desktop-client-report', () => ({
  setDesktopReportUpdateStatus: vi.fn()
}))
vi.mock('./lifecycle/updater-setup', () => ({
  UpdaterSetup: class {
    getUpdateStatus() {
      return { state: 'checking' }
    }
    isQuittingForUpdate() {
      return false
    }
  }
}))

// A shared production chunk can evaluate both modules before the first IPC status read.
for (const custom of [true, false]) {
  for (const customFirst of [true, false]) {
    it(`keeps the selected updater (custom=${custom}, customFirst=${customFirst})`, async () => {
      vi.resetModules()
      build.custom = custom
      build.finish.mockClear()
      build.stop.mockClear()
      const slot = await import('./updater-service-slot')
      if (customFirst) {
        await import('./custom-updater')
        await import('./updater-service')
      } else {
        await import('./updater-service')
        await import('./custom-updater')
      }
      const selected = await slot.loadUpdaterService()
      expect(slot.getLoadedUpdateStatus()).toEqual(selected.getUpdateStatus())
      expect(slot.isQuittingForUpdate()).toBe(custom)
      await slot.stopLoadedUpdater()
      await slot.finishCustomUpdateQuit('closed')
      expect(build.stop).toHaveBeenCalledTimes(Number(custom))
      expect(build.finish.mock.calls).toEqual(custom ? [['closed']] : [])
    })
  }
}
