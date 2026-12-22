// @vitest-environment happy-dom

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PublicKnownRuntimeEnvironment } from '../../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { useRuntimeEnvironmentRemoval } from './use-runtime-environment-removal'

const { toast } = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('sonner', () => ({ toast }))

const server: PublicKnownRuntimeEnvironment = {
  id: 'old-server',
  name: 'Old server',
  createdAt: 1,
  updatedAt: 1,
  lastUsedAt: null,
  runtimeId: null,
  endpoints: [],
  preferredEndpointId: 'none'
}
const remove = vi.fn()
const loadEnvironments = vi.fn(async () => {})
const originalApi = window.api

beforeEach(() => {
  vi.clearAllMocks()
  Reflect.set(window, 'api', { runtimeEnvironments: { remove } })
})
afterEach(() => {
  cleanup()
  Reflect.set(window, 'api', originalApi)
})

const renderRemoval = () =>
  renderHook(() =>
    useRuntimeEnvironmentRemoval({ mountedRef: { current: true }, loadEnvironments })
  ).result

it('refuses to remove the default host for new projects', async () => {
  const removal = renderRemoval()
  await act(async () => {
    expect(await removal.current.removeEnvironment(server, true)).toBe(false)
  })
  expect(remove).not.toHaveBeenCalled()
  expect(removal.current.removeError).toMatch(/default host for new projects/)
  expect(removal.current.removingId).toBeNull()
})

it('removes another saved server and reloads the list', async () => {
  let finish: (value: object) => void = () => {}
  remove.mockReturnValue(new Promise((resolve) => (finish = resolve)))
  const removal = renderRemoval()
  let removed: Promise<boolean> | undefined
  act(() => {
    removed = removal.current.removeEnvironment(server, false)
  })
  expect(removal.current.removingId).toBe('old-server')
  await act(async () => {
    finish({ removed: server })
    expect(await removed).toBe(true)
  })
  expect(remove).toHaveBeenCalledExactlyOnceWith({ selector: 'old-server' })
  expect(loadEnvironments).toHaveBeenCalledOnce()
  expect(toast.success).toHaveBeenCalledWith('Removed Old server.')
  expect(removal.current.removingId).toBeNull()
})

it('shows why a removal failed and can be tried again', async () => {
  remove.mockRejectedValueOnce(new Error('disk full')).mockResolvedValueOnce({ removed: server })
  const removal = renderRemoval()
  await act(async () => {
    expect(await removal.current.removeEnvironment(server, false)).toBe(false)
  })
  expect(removal.current.removeError).toBe('disk full')
  expect(removal.current.removingId).toBeNull()
  await act(async () => {
    expect(await removal.current.removeEnvironment(server, false)).toBe(true)
  })
  expect(removal.current.removeError).toBeNull()
})
