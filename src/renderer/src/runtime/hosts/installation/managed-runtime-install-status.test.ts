import { afterEach, expect, it, vi } from 'vitest'
import { installManagedRuntime } from './managed-runtime-install-status'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('../../rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: call }))
vi.mock('../../rpc/subscriptions/runtime-rpc-subscribe', () => ({ subscribeRuntimeRpc: vi.fn() }))

afterEach(() => call.mockReset())

const on = (agent: string) => ({
  target: { kind: 'environment' as const, environmentId: 'old-host' },
  runtimeId: 'r1',
  agent
})

it('never asks an older host to install a removed agent', async () => {
  await expect(installManagedRuntime(on('opencode'))).rejects.toThrow("can't run this agent")
  expect(call).not.toHaveBeenCalled()
})

it('still installs a supported agent', async () => {
  call.mockResolvedValue({ revision: 1 })
  await installManagedRuntime(on('codex')).catch(() => {})
  expect(call.mock.calls[0]?.[1]).toBe('managedRuntime.install')
})
