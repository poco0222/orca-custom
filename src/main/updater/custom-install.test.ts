import type * as Fs from 'node:fs/promises'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import {
  armInstall,
  confirmTrial,
  finishCustomQuit,
  isCustomUpdateQuit,
  updatesRoot
} from './custom-install'

const state = vi.hoisted(() => ({
  home: '',
  script: '',
  quit: Promise.withResolvers<void>(),
  flushing: Promise.withResolvers<void>(),
  flush: Promise.withResolvers<void>()
}))

vi.mock('electron', () => ({
  app: { getPath: () => state.home, quit: () => state.quit.resolve() }
}))
vi.mock('../window/app-window-registry', () => {
  const window = { isDestroyed: () => false, webContents: { executeJavaScript: async () => true } }
  return { mainWindow: () => window }
})
vi.mock('./lifecycle/automatic-install-blocking-work', () => ({
  hasAutomaticInstallBlockingWork: () => false
}))
vi.mock('@orca/process-host', () => ({
  runProcess: async () => ({ code: 0 }),
  spawnProcess: ({ args }: { args: string[] }) => {
    state.script = args[1]
    writeFileSync(state.script.replace(/\.py$/, '.ready'), String(process.pid))
    return Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, unref() {} })
  }
}))
vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof Fs>()
  return {
    ...fs,
    open: async (...args: Parameters<typeof fs.open>) => {
      const handle = await fs.open(...args)
      const sync = handle.sync.bind(handle)
      handle.sync = async () => {
        state.flushing.resolve()
        await state.flush.promise
        await sync()
      }
      return handle
    }
  }
})

it.each(['flush-error', 'cancel', 'closed', 'failed'] as const)(
  'publishes only flushed quit receipts: %s',
  async (outcome) => {
    const resources = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
    state.home = mkdtempSync(join(tmpdir(), 'custom-quit-'))
    state.quit = Promise.withResolvers<void>()
    state.flushing = Promise.withResolvers<void>()
    state.flush = Promise.withResolvers<void>()
    try {
      Object.defineProperty(process, 'resourcesPath', { configurable: true, value: state.home })
      mkdirSync(updatesRoot(), { recursive: true, mode: 0o700 })
      mkdirSync(join(state.home, 'orca-custom'))
      writeFileSync(join(state.home, 'orca-custom/install.py'), 'fixture')
      await Promise.race([armInstall({}, 'version', 'digest', () => true), state.quit.promise])
      const closed = state.script.replace(/\.py$/, '.closed')
      const cancel = state.script.replace(/\.py$/, '.cancel')
      const failed = state.script.replace(/\.py$/, '.failed')
      const written = finishCustomQuit(outcome === 'flush-error' ? 'closed' : outcome)
      if (outcome === 'cancel') {
        expect(isCustomUpdateQuit()).toBe(false)
      }
      await state.flushing.promise
      expect([closed, cancel, failed].some(existsSync)).toBe(false)
      if (outcome === 'flush-error') {
        state.flush.reject(new Error('disk full'))
        await expect(written).rejects.toThrow('disk full')
      } else {
        state.flush.resolve()
        await written
        expect(readFileSync(state.script.replace(/\.py$/, `.${outcome}`), 'utf8')).toBe(
          String(process.pid)
        )
      }
      expect(existsSync(closed)).toBe(outcome === 'closed')
      expect(existsSync(cancel)).toBe(outcome === 'cancel')
      expect(existsSync(failed)).toBe(outcome === 'failed')
    } finally {
      if (resources) {
        Object.defineProperty(process, 'resourcesPath', resources)
      } else {
        Reflect.deleteProperty(process, 'resourcesPath')
      }
      rmSync(state.home, { recursive: true, force: true })
    }
  }
)

it('holds the healthy receipt until the existing orchestration database has migrated', async () => {
  state.home = mkdtempSync(join(tmpdir(), 'custom-trial-'))
  state.flush = Promise.withResolvers<void>()
  state.flush.resolve()
  const file = join(updatesRoot(), 'trial.healthy')
  const resources = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
  try {
    Object.defineProperty(process, 'resourcesPath', { configurable: true, value: state.home })
    Object.defineProperty(process, 'orcaCustomTrial', { configurable: true, value: 'trial' })
    mkdirSync(updatesRoot(), { recursive: true, mode: 0o700 })
    await expect(confirmTrial({ prepareCustomTrial: () => false })).rejects.toThrow('not ready')
    expect(existsSync(file)).toBe(false)
    await expect(
      confirmTrial({
        prepareCustomTrial: () => {
          throw new Error('migration failed')
        }
      })
    ).rejects.toThrow('migration failed')
    expect(existsSync(file)).toBe(false)
    await confirmTrial({ prepareCustomTrial: (schema) => schema === 58 })
    expect(readFileSync(file, 'utf8')).toBe(String(process.pid))
  } finally {
    Reflect.deleteProperty(process, 'orcaCustomTrial')
    if (resources) {
      Object.defineProperty(process, 'resourcesPath', resources)
    } else {
      Reflect.deleteProperty(process, 'resourcesPath')
    }
    rmSync(state.home, { recursive: true, force: true })
  }
})
