import { expect, it, vi } from 'vitest'
import type { IpcHandleListener } from './lazy-ipc-handle-group'
import type { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import { normalizeLoadedDeviceRow } from '../runtime/rpc/server/pairing/device-registry-row-validation'
import { registerMobileHandlers } from './mobile'

vi.mock('electron', () => ({ ipcMain: {} }))

it('separates pending legacy credentials from desktop grants and confirms removal only after a readable refresh', async () => {
  const rows = [undefined, 'mobile', 'runtime', 'runtime'].map((scope, index) =>
    normalizeLoadedDeviceRow({
      deviceId: String(index),
      name: 'saved',
      pairedAt: 1,
      lastSeenAt: 0,
      scope,
      parentDeviceId: index === 3 ? '2' : undefined,
      grants: ['desktop-control']
    })!
  )
  expect(rows[0]?.grants).toBeUndefined()
  expect(rows[1]?.grants).toBeUndefined()
  expect(rows[2]?.grants).toEqual(['desktop-control'])
  let readable = true
  const registry = { listDevices: vi.fn(() => rows), isReadable: () => readable }
  const rpc = {
    getDeviceRegistry: () => registry,
    revokeMobileDevice: async () => false,
    revokeRuntimeAccess: () => false
  }
  const handlers = new Map<string, IpcHandleListener>()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the IPC fixture implements every RPC member used by these handlers.
  registerMobileHandlers(rpc as unknown as OrcaRuntimeRpcServer, {
    handle: (key, fn) => handlers.set(key, fn)
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: these handlers ignore the event.
  const event = {} as Electron.IpcMainInvokeEvent
  const call = (name: string, deviceId?: string) =>
    handlers.get(`mobile:${name}`)!(event, { deviceId })
  expect(call('listDevices')).toMatchObject({ devices: [{ deviceId: '0' }, { deviceId: '1' }] })
  expect(call('listRuntimeAccessGrants')).toMatchObject({ grants: [{ deviceId: '2' }] })
  for (const [method, id] of [
    ['revokeDevice', '0'],
    ['revokeRuntimeAccess', '2']
  ] as const) {
    expect(await call(method, id)).toEqual({ revoked: false })
    expect(await call(method, 'missing')).toEqual({ revoked: false, alreadyRevoked: true })
    registry.listDevices.mockImplementationOnce(() => {
      readable = false
      return []
    })
    expect(await call(method, 'missing')).toEqual({ revoked: false })
    readable = true
  }
})
