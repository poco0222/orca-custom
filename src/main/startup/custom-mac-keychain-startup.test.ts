import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { app, dialog } from 'electron'
import * as activation from '../window/activation/foreground-activation-policy'
import { waitForCustomMacKeychain } from './custom-mac-keychain-startup'
import {
  createServeDesktopActivationGate,
  releaseDesktopActivationAfter
} from './serve-launch/serve-desktop-activation'

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  const events = new EventEmitter()
  return {
    app: Object.assign(events, {
      whenReady: () => Promise.resolve(),
      quit: () => events.emit('before-quit'),
      setActivationPolicy: () => {}
    }),
    dialog: { showErrorBox: vi.fn() }
  }
})

type Options = Parameters<typeof waitForCustomMacKeychain>[0]
type Result = Awaited<ReturnType<Options['unlock']>>
function start(unlock: Options['unlock'], overrides: Partial<Options> = {}) {
  let actions: Parameters<Options['createWindow']>[0] | undefined
  const states: string[] = []
  const readSeal = vi.fn(async () => Buffer.from('synthetic'))
  const onQuit = vi.fn()
  const ready = waitForCustomMacKeychain({
    readSeal,
    unlock,
    onQuit,
    onActivate: () => {},
    createWindow: (callbacks) => {
      actions = callbacks
      return {
        update: (state) => states.push(state),
        dispose: () => states.push('disposed')
      }
    },
    ...overrides
  })
  return { ready, states, readSeal, onQuit, actions: () => actions }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(activation, 'isBackgroundLaunch').mockReturnValue(false)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  app.removeAllListeners()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.useRealTimers()
})

it('holds activations through denial and lock, admits one explicit retry at a time with the original seal', async () => {
  const activateWindow = vi.fn()
  const gate = createServeDesktopActivationGate({ initialState: 'initializing', activateWindow })
  const attempts: Result[] = ['denied', 'locked', 'ready']
  const seen: Buffer[] = []
  const run = start(
    async (seal) => {
      seen.push(seal)
      return attempts.shift() ?? 'failed'
    },
    { onActivate: () => gate.requestActivation() }
  )
  app.emit('activate')
  await vi.advanceTimersByTimeAsync(0)
  expect(run.states).toEqual(['denied'])
  run.actions()?.retry()
  run.actions()?.retry()
  await vi.advanceTimersByTimeAsync(0)
  expect(run.states).toEqual(['denied', 'waiting', 'locked'])
  run.actions()?.retry()
  expect(await run.ready).toBe(true)
  run.actions()?.retry()
  expect(run.readSeal).toHaveBeenCalledTimes(1)
  expect(seen).toHaveLength(3)
  expect(new Set(seen).size).toBe(1)
  expect(activateWindow).not.toHaveBeenCalled()
  releaseDesktopActivationAfter(gate, () => {})()
  expect(activateWindow).toHaveBeenCalledTimes(1)
  expect(run.onQuit).not.toHaveBeenCalled()
})

it.each(['close', 'quit'])(
  'cancels a suspended request on %s without processing late results',
  async (action) => {
    const pending = Promise.withResolvers<Result>()
    const run = start(() => pending.promise)
    await vi.advanceTimersByTimeAsync(1500)
    expect(run.states).toEqual(['waiting'])
    if (action === 'close') {
      run.actions()?.quit()
    } else {
      app.quit()
    }
    expect(await run.ready).toBe(false)
    pending.resolve(action === 'close' ? 'ready' : 'missing')
    await vi.advanceTimersByTimeAsync(0)
    expect(run.states).toEqual(['waiting', 'disposed'])
    expect(run.onQuit).toHaveBeenCalledTimes(1)
    expect(dialog.showErrorBox).not.toHaveBeenCalled()
  }
)

it('stops before reading the seal on early quit', async () => {
  const run = start(async () => 'ready')
  app.quit()
  expect(await run.ready).toBe(false)
  expect(run.readSeal).not.toHaveBeenCalled()
  expect(run.onQuit).toHaveBeenCalledTimes(1)
})

it('never contacts the keychain on an unreadable seal', async () => {
  const unlock = vi.fn<Options['unlock']>()
  const run = start(unlock, {
    readSeal: async () => {
      throw new Error('synthetic')
    }
  })
  expect(await run.ready).toBe(false)
  expect(unlock).not.toHaveBeenCalled()
  expect(run.onQuit).toHaveBeenCalledTimes(1)
  expect(dialog.showErrorBox).toHaveBeenCalledTimes(1)
})

it.each(['ready', 'locked', 'denied', 'missing', 'invalid-seal', 'failed'] as const)(
  'uses noninteractive background access for %s',
  async (result) => {
    vi.mocked(activation.isBackgroundLaunch).mockReturnValue(true)
    const unlock = vi.fn<Options['unlock']>().mockResolvedValue(result)
    const onActivate = vi.fn()
    const run = start(unlock, { onActivate })
    app.emit('activate')
    expect(onActivate).not.toHaveBeenCalled()
    expect(await run.ready).toBe(result === 'ready')
    expect(unlock).toHaveBeenCalledWith(Buffer.from('synthetic'), { interactive: false })
    expect(run.states).toEqual([])
    expect(dialog.showErrorBox).not.toHaveBeenCalled()
  }
)

it('admits immediate success without opening a window', async () => {
  const run = start(async () => 'ready')
  expect(await run.ready).toBe(true)
  await vi.advanceTimersByTimeAsync(2000)
  expect(run.states).toEqual([])
})

it.each(['missing', 'invalid-seal', 'failed'] as const)(
  'closes startup on %s without exposing a retry',
  async (result) => {
    const run = start(async () => result)
    expect(await run.ready).toBe(false)
    expect(run.actions()).toBeUndefined()
    expect(run.onQuit).toHaveBeenCalledTimes(1)
    expect(dialog.showErrorBox).toHaveBeenCalledTimes(1)
  }
)
