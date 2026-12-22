// New mobile offers are disabled. Previously paired devices remain revocable by their creator.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RemoteRuntimeSharedControlConnection } from '../../../../../shared/remote-runtime/control/remote-runtime-shared-control-connection'
import {
  PAIRED_DESKTOP_CREATE_MOBILE_OFFER_METHOD,
  PAIRED_DESKTOP_LIST_MOBILE_METHOD,
  PAIRED_DESKTOP_MOBILE_OFFER_RUNTIME_CAPABILITY,
  PAIRED_DESKTOP_REVOKE_MOBILE_METHOD
} from '../../../../../shared/remote-runtime/pairing/paired-desktop-mobile-offer-contract'
import { parsePairingCode } from '../../../../../shared/remote-runtime/pairing/pairing'
import { pairedRuntimeConnectionFromOffer } from '../../../../../shared/remote-runtime/pairing/paired-runtime-connection'
import { OrcaRuntimeService } from '../../../orca-runtime'
import type { RpcRequest } from '../../core'
import type { RpcDispatchStreamingOptions } from '../../dispatch/dispatcher-stream-options'
import { OrcaRuntimeRpcServer } from '../runtime-rpc'
import type { DeviceEntry } from './device-entry'

class TestRpcServer extends OrcaRuntimeRpcServer {
  inspectPairedDesktopGate(device: DeviceEntry) {
    return this.pairedDesktopMobileOffers(device, undefined)
  }

  dispatchWithScope(request: RpcRequest, options: RpcDispatchStreamingOptions) {
    return this.dispatcher.dispatch(request, options)
  }
}

describe('paired desktop mobile offers security boundary', () => {
  it('refuses new mobile offers and isolates existing mobile grants by desktop', async () => {
    const userDataPath = mkdtempSync(join(tmpdir(), 'orca-paired-desktop-mobile-offer-'))
    const server = new TestRpcServer({
      runtime: new OrcaRuntimeService(),
      userDataPath,
      enableWebSocket: true,
      wsPort: 0
    })
    await server.start()

    const connections: RemoteRuntimeSharedControlConnection[] = []
    const connect = (offerUrl: string) => {
      const parsed = parsePairingCode(offerUrl)!
      const conn = new RemoteRuntimeSharedControlConnection(
        pairedRuntimeConnectionFromOffer(parsed)
      )
      connections.push(conn)
      return conn
    }

    try {
      const registry = server.getDeviceRegistry()!
      const desktopAOffer = server.createPairingOffer({
        address: '127.0.0.1',
        scope: 'runtime',
        name: 'Desktop A'
      })
      if (!desktopAOffer.available) {
        throw new Error('Expected Desktop A pairing offer')
      }
      registry.updateLastSeen(desktopAOffer.deviceId)
      const desktopBOffer = server.createPairingOffer({
        address: '127.0.0.1',
        scope: 'runtime',
        name: 'Desktop B'
      })
      const phoneOffer = server.createPairingOffer({
        address: '127.0.0.1',
        scope: 'mobile',
        name: 'Direct Phone'
      })
      if (!desktopBOffer.available || !phoneOffer.available) {
        throw new Error('Expected test pairing offers')
      }

      const desktopAConn = connect(desktopAOffer.pairingUrl)
      const phoneConn = connect(phoneOffer.pairingUrl)

      const status = await desktopAConn.request<{ capabilities?: string[] }>(
        'status.get',
        undefined,
        5000
      )
      expect(status).toMatchObject({ ok: true })
      if (status.ok) {
        expect(status.result.capabilities).toContain(PAIRED_DESKTOP_MOBILE_OFFER_RUNTIME_CAPABILITY)
      }

      const before = registry.listDevices().map((device) => device.deviceId)
      for (const connectionMode of ['local-only', 'automatic']) {
        const result = await desktopAConn.request(
          PAIRED_DESKTOP_CREATE_MOBILE_OFFER_METHOD,
          { connectionMode },
          5000
        )
        expect(result).toMatchObject({
          ok: true,
          result: { available: false, reason: 'mobile_pairing_disabled' }
        })
      }
      expect(registry.listDevices().map((device) => device.deviceId)).toEqual(before)
      expect(new URL(server.getWebSocketEndpoint()!).hostname).toBe('127.0.0.1')

      const seedPhone = (createdByDeviceId: string) => {
        const phone = registry.addDevice('Existing phone', 'mobile', 'network', [], {
          createdByDeviceId
        })
        registry.updateLastSeen(phone.deviceId)
        return phone.deviceId
      }
      const anchorId = seedPhone(desktopAOffer.deviceId)
      const forked = registry.forkDeviceKey(anchorId, 'B'.repeat(43), 'iPhone 16')
      const otherDeviceId = seedPhone(desktopBOffer.deviceId)

      const listA = await desktopAConn.request(PAIRED_DESKTOP_LIST_MOBILE_METHOD, null, 5000)
      expect(listA).toMatchObject({
        ok: true,
        result: { devices: [{ deviceId: forked.deviceId, name: 'iPhone 16' }] }
      })

      // Desktop A cannot revoke Desktop B's phone or Desktop B itself.
      expect(
        await desktopAConn.request(
          PAIRED_DESKTOP_REVOKE_MOBILE_METHOD,
          { deviceId: otherDeviceId },
          5000
        )
      ).toMatchObject({ ok: true, result: { status: 'not_found' } })
      expect(
        await desktopAConn.request(
          PAIRED_DESKTOP_REVOKE_MOBILE_METHOD,
          { deviceId: desktopBOffer.deviceId },
          5000
        )
      ).toMatchObject({ ok: true, result: { status: 'not_found' } })

      // Desktop A can revoke its own forked phone, cleaning up the superseded anchor too.
      expect(
        await desktopAConn.request(
          PAIRED_DESKTOP_REVOKE_MOBILE_METHOD,
          { deviceId: forked.deviceId },
          5000
        )
      ).toMatchObject({ ok: true, result: { status: 'revoked' } })
      expect(registry.getDevice(forked.deviceId)).toBeNull()
      expect(registry.getDevice(anchorId)).toBeNull()

      await expect(
        phoneConn.request(PAIRED_DESKTOP_LIST_MOBILE_METHOD, null, 5000)
      ).rejects.toMatchObject({ code: 'unauthorized' })
      expect(registry.getDevice(phoneOffer.deviceId)).not.toBeNull()

      // Delegated phone, browser child, ephemeral browser, and bot-share teammate are refused.
      const desktopAEntry = registry.getDevice(desktopAOffer.deviceId)!
      const [delegatedPhone, browserChild] = registry.upsertDelegatedMobileDevices(desktopAEntry, [
        { phoneKey: 'p1', name: 'Relayed Phone' },
        { phoneKey: 'b1', name: 'Browser Child', scope: 'runtime', browser: true }
      ])
      const ephemeralFork = registry.forkDeviceKey(
        desktopAOffer.deviceId,
        'C'.repeat(43),
        'Browser Tab',
        { ephemeral: true }
      )
      expect(server.inspectPairedDesktopGate(delegatedPhone!)).toBeUndefined()
      expect(server.inspectPairedDesktopGate(browserChild!)).toBeUndefined()
      expect(server.inspectPairedDesktopGate(ephemeralFork)).toBeUndefined()

      // Teammate (bot-share) is refused in both chats-only and workspace tiers.
      for (const workspaceTier of [undefined, true as const]) {
        const res = await server.dispatchWithScope(
          {
            id: 'teammate-req',
            authToken: '',
            method: PAIRED_DESKTOP_CREATE_MOBILE_OFFER_METHOD,
            params: { connectionMode: 'automatic' }
          },
          {
            callerScope: {
              kind: 'bot-share',
              botId: 'bot-1',
              accountId: 'acct-1',
              ...(workspaceTier ? { workspaceTier } : {})
            }
          }
        )
        expect(res).toMatchObject({ ok: false, error: { code: 'forbidden' } })
      }

      // Revoking Desktop B cascades to the phone Desktop B created.
      expect(server.revokeRuntimeAccess(desktopBOffer.deviceId)).toBe(true)
      expect(registry.getDevice(otherDeviceId)).toBeNull()
    } finally {
      for (const conn of connections) {
        conn.close()
      }
      await server.stop()
      rmSync(userDataPath, { recursive: true, force: true })
    }
  })
})
