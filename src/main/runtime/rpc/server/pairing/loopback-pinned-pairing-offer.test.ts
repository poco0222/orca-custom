import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from '../../../orca-runtime'
import { OrcaRuntimeRpcServer } from '../runtime-rpc'
import { createOwnerPairingOffer, requestRuntimePairingOffer } from './pairing-offer-requests'

describe('pairing a loopback-pinned server', () => {
  it('refuses legacy offers and keeps the listener on loopback without a direct route', async () => {
    const userDataPath = mkdtempSync(join(tmpdir(), 'orca-loopback-pinned-pairing-'))
    const server = new OrcaRuntimeRpcServer({
      runtime: new OrcaRuntimeService(),
      userDataPath,
      enableWebSocket: true,
      wsPort: 0,
      pinnedBindHost: '127.0.0.1'
    })
    await server.start()
    const exposure = vi.spyOn(server, 'ensureNetworkExposure')
    const noRouteLookup = async (): Promise<null> => null
    try {
      expect(server.getBoundWebSocketHost()).toBe('127.0.0.1')
      const registry = server.getDeviceRegistry()!
      expect(server.createPairingOffer({ scope: 'mobile' })).toMatchObject({ available: false })
      const direct = await createOwnerPairingOffer(server, { scope: 'runtime' }, noRouteLookup)
      expect(direct).toMatchObject({ available: false, reason: 'invalid_advertised_endpoint' })
      expect(exposure).not.toHaveBeenCalled()
      expect(registry.listDevices()).toEqual([])
      expect(new URL(server.getWebSocketEndpoint()!).hostname).toBe('127.0.0.1')
      const local = await requestRuntimePairingOffer(server, {
        address: '127.0.0.1',
        reach: 'this-computer'
      })
      expect(local).toMatchObject({ available: true })
      expect(exposure).not.toHaveBeenCalled()
      expect(server.getBoundWebSocketHost()).toBe('127.0.0.1')
    } finally {
      await server.stop()
      rmSync(userDataPath, { recursive: true, force: true })
    }
  })
})
