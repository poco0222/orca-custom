// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

type Call = {
  method: string
  allowed?: boolean
  answer: (result: unknown) => void
  fail: () => void
}
const calls = vi.hoisted((): Call[] => [])
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({
  callRuntimeRpc: (_target: unknown, method: string, params: { allowed?: boolean }) =>
    method === 'status.get'
      ? Promise.resolve({})
      : new Promise((resolve, reject) => {
          calls.push({
            method,
            allowed: params.allowed,
            answer: resolve,
            fail: () => reject(new Error('offline'))
          })
        })
}))

const servers = (access: 'allowed' | 'dismissed'): unknown => ({
  servers: [{ environmentId: 'env-s', serverName: 's', serverKey: 'k', access, supported: true }]
})
const step = (run: () => void): Promise<void> => act(async () => run())
const take = (method: string): Call => {
  const index = calls.findIndex((call) => call.method === method)
  expect(index).toBeGreaterThanOrEqual(0)
  return calls.splice(index, 1)[0]
}
const takeRead = (): Call => take('pairedServerAsks.servers')
const takeWrite = (): Call => take('pairedServerAsks.setServerAccess')

const IDS = ['env-s']

async function openSwitch(access: 'allowed' | 'dismissed') {
  // The shared read outlives a test; each one starts from its own.
  vi.resetModules()
  const { usePairedServerAgentAccess } = await import('./use-paired-server-agent-access')
  const open = () =>
    renderHook(() => {
      const { servers: shown, setAccess } = usePairedServerAgentAccess(IDS)
      return { shown: [...shown.values()][0]?.access, setAccess }
    })
  const view = open()
  await step(() => takeRead().answer(servers(access)))
  expect(view.result.current.shown).toBe(access)
  return { ...view, open }
}

beforeEach(() => {
  calls.length = 0
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(cleanup)

it('shows a revoke that failed as still allowed when the re-read fails too', async () => {
  const { result } = await openSwitch('allowed')
  await step(() => result.current.setAccess('env-s', false))
  expect(result.current.shown).toBe('dismissed')
  await step(() => takeWrite().fail())
  await step(() => takeRead().fail())
  expect(result.current.shown).toBe('allowed')
})

it('keeps the last of quick choices over reads and writes of earlier ones', async () => {
  const { result } = await openSwitch('allowed')
  await step(() => result.current.setAccess('env-s', false))
  await step(() => result.current.setAccess('env-s', true))
  await step(() => takeWrite().answer({}))
  for (const read of calls.splice(0).filter((call) => call.method.endsWith('servers'))) {
    await step(() => read.answer(servers('dismissed')))
    expect(result.current.shown).toBe('allowed')
  }
})

it('never lets a read sent before a saved choice undo it, even when the next read fails', async () => {
  const { emitBotsChangedWindowEvent } = await import('@/lib/bots-changed-window-event')
  const { result } = await openSwitch('allowed')
  await step(() => emitBotsChangedWindowEvent('local'))
  const early = takeRead()
  await step(() => result.current.setAccess('env-s', false))
  await step(() => takeWrite().answer({}))
  await step(() => early.answer(servers('allowed')))
  expect(result.current.shown).toBe('dismissed')
  await step(() => takeRead().fail())
  expect(result.current.shown).toBe('dismissed')
})

it('shows a choice saved after Settings closed when it opens again', async () => {
  const { result, unmount, open } = await openSwitch('allowed')
  await step(() => result.current.setAccess('env-s', false))
  unmount()
  const again = open()
  await step(() => takeWrite().answer({}))
  for (const read of calls.splice(0)) {
    await step(() => read.fail())
  }
  expect(again.result.current.shown).toBe('dismissed')
})
