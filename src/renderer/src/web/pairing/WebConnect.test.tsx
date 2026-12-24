// @vitest-environment happy-dom

import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import WebConnect from './WebConnect'
import { readStoredWebRuntimeEnvironment } from './web-runtime-environment'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('../runtime/client/web-runtime-client', () => ({
  WebRuntimeClient: class {
    call = call
    close(): void {}
  }
}))

type Scope = { scope?: unknown }
type ServerScope = { deviceScope?: unknown }

function connectWith(link: Scope): ReturnType<typeof vi.fn> {
  const onConnected = vi.fn()
  const offer = {
    v: 2,
    endpoint: 'ws://127.0.0.1:6768',
    deviceToken: 'token',
    publicKeyB64: 'public-key',
    ...link
  }
  render(<WebConnect initialPairingInput={btoa(JSON.stringify(offer))} onConnected={onConnected} />)
  return onConnected
}

const serverReports = (result: ServerScope): void => {
  call.mockResolvedValue({ ok: true, result, _meta: { runtimeId: 'r' } })
}

beforeEach(() => call.mockReset())
afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

const NOT_RUNTIME = ['mobile', '', null, false, 0, 'Runtime', ['runtime'], {}]

it.each(NOT_RUNTIME)(
  'turns away a link with scope %j without contacting the server',
  async (scope) => {
    serverReports({ deviceScope: 'runtime' })
    const onConnected = connectWith({ scope })
    expect(await screen.findByText(/grants limited access/)).toBeTruthy()
    expect(call).not.toHaveBeenCalled()
    expect(onConnected).not.toHaveBeenCalled()
    expect(readStoredWebRuntimeEnvironment()).toBeNull()
  }
)

it.each(NOT_RUNTIME)(
  'turns away an unscoped link when the server reports scope %j',
  async (deviceScope) => {
    serverReports({ deviceScope })
    const onConnected = connectWith({})
    expect(await screen.findByText(/grants limited access/)).toBeTruthy()
    expect(onConnected).not.toHaveBeenCalled()
    expect(readStoredWebRuntimeEnvironment()).toBeNull()
  }
)

it.each<ServerScope>([{ deviceScope: 'runtime' }, {}])(
  'connects an unscoped link when the server status is %j',
  async (status) => {
    serverReports(status)
    const onConnected = connectWith({})
    await waitFor(() => expect(onConnected).toHaveBeenCalledOnce())
    expect(readStoredWebRuntimeEnvironment()).not.toBeNull()
  }
)
