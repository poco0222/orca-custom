import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from '../../../orca-runtime'
import { OrcaRuntimeRpcServer } from '../runtime-rpc'
import { createOwnerPairingOffer } from './pairing-offer-requests'
import { PairingCreateOfferParamsSchema } from '../../../../../shared/remote-runtime/pairing/pairing-create-offer-contract'
import type * as PairingNetworkInterfaces from './network/pairing-network-interfaces'

// A machine with no usable interface (offline, or every address filtered): no direct candidate.
vi.mock('./network/pairing-network-interfaces', async (importOriginal) => ({
  ...(await importOriginal<typeof PairingNetworkInterfaces>()),
  getDefaultPairingAddress: async () => null
}))

describe('pairing an unpinned server with no direct route', () => {
  it('refuses legacy offers and keeps the listener on loopback without a direct route', async () => {
    const userDataPath = mkdtempSync(join(tmpdir(), 'orca-relay-offer-no-route-'))
    const server = new OrcaRuntimeRpcServer({
      runtime: new OrcaRuntimeService(),
      userDataPath,
      enableWebSocket: true,
      wsPort: 0
    })
    await server.start()
    const exposure = vi.spyOn(server, 'ensureNetworkExposure')
    try {
      expect(server.getBoundWebSocketHost()).toBe('127.0.0.1')
      const registry = server.getDeviceRegistry()!
      expect(
        PairingCreateOfferParamsSchema.safeParse({ scope: 'mobile', relay: true }).success
      ).toBe(false)
      expect(server.createPairingOffer({ scope: 'mobile' })).toMatchObject({ available: false })
      const direct = await createOwnerPairingOffer(server, { scope: 'runtime' })
      expect(direct).toMatchObject({ available: false, reason: 'invalid_advertised_endpoint' })
      expect(exposure).not.toHaveBeenCalled()
      expect(registry.listDevices()).toEqual([])
      expect(new URL(server.getWebSocketEndpoint()!).hostname).toBe('127.0.0.1')

      // Simulate credentials saved by an older host, including a phone that once used the LAN.
      const relay = registry.addDevice('Old Relay phone', 'mobile', 'relay')
      registry.updateLastSeen(relay.deviceId)
      const lan = registry.addDevice('Old LAN phone', 'mobile', 'network')
      registry.updateLastSeen(lan.deviceId)
      await server.stop()
      const restarted = new OrcaRuntimeRpcServer({
        runtime: new OrcaRuntimeService(),
        userDataPath,
        enableWebSocket: true,
        wsPort: 0
      })
      await restarted.start()
      try {
        expect(restarted.getBoundWebSocketHost()).toBe('127.0.0.1')
        const saved = restarted.getDeviceRegistry()!
        expect(saved.getDevice(relay.deviceId)?.pairingReach).toBe('relay')
        expect(saved.getDevice(lan.deviceId)?.pairingReach).toBe('network')
        expect(saved.validateToken(lan.token, 'runtime')).toBeNull()
        saved.addDevice('Pending desktop', 'runtime', 'network')
      } finally {
        await restarted.stop()
      }

      // Only a connected runtime grant permits the next launch to listen on all interfaces.
      const reopened = new OrcaRuntimeRpcServer({
        runtime: new OrcaRuntimeService(),
        userDataPath,
        enableWebSocket: true,
        wsPort: 0
      })
      await reopened.start()
      try {
        expect(reopened.getBoundWebSocketHost()).toBe('127.0.0.1')
        const reopenedRegistry = reopened.getDeviceRegistry()!
        reopenedRegistry.updateLastSeen(reopenedRegistry.listPendingDevices('runtime')[0]!.deviceId)
      } finally {
        await reopened.stop()
      }
      const widened = new OrcaRuntimeRpcServer({
        runtime: new OrcaRuntimeService(),
        userDataPath,
        enableWebSocket: true,
        wsPort: 0
      })
      await widened.start()
      try {
        expect(widened.getBoundWebSocketHost()).toBe('0.0.0.0')
      } finally {
        await widened.stop()
      }
    } finally {
      await server.stop()
      rmSync(userDataPath, { recursive: true, force: true })
    }
  })
})
