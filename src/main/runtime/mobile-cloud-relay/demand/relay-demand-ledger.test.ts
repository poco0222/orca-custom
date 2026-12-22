import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { DeviceRegistry } from '../../rpc/server/pairing/device-registry'
import { RelayRevokeOutbox } from '../pairing/relay-revoke-outbox'
import { RelayDemandLedger } from './relay-demand-ledger'

it('keeps legacy phones revocable without keeping Relay alive for them', () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-phone-demand-'))
  try {
    const now = 1_800_000_000_000
    const registry = new DeviceRegistry(dir)
    const revokeOutbox = new RelayRevokeOutbox(dir)
    const ownerIdentityKey = 'owner'
    const relayHostId = 'desktop'
    const { deviceId } = registry.addDevice('Old phone', 'mobile')
    const binding = { ownerIdentityKey, relayHostId, relayDeviceId: deviceId }
    registry.setRelayBinding(deviceId, binding)
    const invite = registry.addDevice('Pending phone', 'mobile')
    registry.setRelayBinding(invite.deviceId, {
      ...binding,
      relayDeviceId: invite.deviceId,
      inviteExpiresAt: now + 60000
    })
    const ledger = new RelayDemandLedger({
      now: () => now,
      deviceRegistry: new DeviceRegistry(dir),
      revokeOutbox,
      relayHostId
    })
    expect(registry.listDevices()).toHaveLength(2)
    expect(ledger.needsLivenessChecks()).toBe(false)
    expect(ledger.hasDemand(ownerIdentityKey)).toBe(false)
    expect(ledger.nextPendingExpiry()).toBeNull()
    const item = revokeOutbox.enqueue(binding)
    expect(ledger.needsLivenessChecks()).toBe(true)
    expect(ledger.hasDemand(ownerIdentityKey)).toBe(true)
    expect(ledger.hasDemand('other')).toBe(false)
    revokeOutbox.remove(item.reqId)
    expect(ledger.needsLivenessChecks()).toBe(false)
    expect(ledger.hasDemand(ownerIdentityKey)).toBe(false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
