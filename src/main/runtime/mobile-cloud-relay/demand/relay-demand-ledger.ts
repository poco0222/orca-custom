import { isTestRelayRuntimeDevice } from '../../../../shared/remote-runtime/pairing/runtime-relay-endpoint'
import type { DeviceRegistry } from '../../rpc/server/pairing/device-registry'
import type { RelayDeviceBinding, RelayRevokeOutbox } from '../pairing/relay-revoke-outbox'

type RelayDemandLedgerOptions = {
  deviceRegistry: DeviceRegistry
  // Teammates reach a shared bot through Relay alone, so their devices keep it up.
  botShareDevices?: () => readonly { relayBinding?: RelayDeviceBinding }[]
  revokeOutbox: RelayRevokeOutbox
  relayHostId: string
  now?: () => number
}

export class RelayDemandLedger {
  private readonly options: RelayDemandLedgerOptions
  private readonly transientRefs = new Map<string, number>()

  constructor(options: RelayDemandLedgerOptions) {
    this.options = options
  }

  acquireTransient(key: string): () => void {
    this.transientRefs.set(key, (this.transientRefs.get(key) ?? 0) + 1)
    let released = false
    return () => {
      if (released) {
        return
      }
      released = true
      const count = this.transientRefs.get(key) ?? 0
      if (count <= 1) {
        this.transientRefs.delete(key)
      } else {
        this.transientRefs.set(key, count - 1)
      }
    }
  }

  hasDemand(ownerIdentityKey: string): boolean {
    if (this.transientRefs.size > 0) {
      return true
    }
    if (this.options.revokeOutbox.pendingFor(ownerIdentityKey, this.options.relayHostId).length) {
      return true
    }
    return this.hasLiveBinding(ownerIdentityKey)
  }

  private hasLiveBinding(ownerIdentityKey?: string): boolean {
    const now = (this.options.now ?? Date.now)()
    return this.relayClients().some(({ relayBinding: binding }) => {
      if (
        !binding ||
        (ownerIdentityKey !== undefined && binding.ownerIdentityKey !== ownerIdentityKey) ||
        binding.relayHostId !== this.options.relayHostId
      ) {
        return false
      }
      // E2EE marks seen before install; only durable credential install removes invite expiry and grants standing demand.
      return binding.inviteExpiresAt === undefined || binding.inviteExpiresAt > now
    })
  }

  // A retained phone is only a revocation record. It must never keep a broker or timer alive.
  needsLivenessChecks(): boolean {
    return (
      this.transientRefs.size > 0 ||
      this.options.revokeOutbox.hasPendingForHost(this.options.relayHostId) ||
      this.hasLiveBinding()
    )
  }

  private relayClients(): readonly { relayBinding?: RelayDeviceBinding }[] {
    return [
      ...this.options.deviceRegistry.listDevices().filter(isTestRelayRuntimeDevice),
      ...(this.options.botShareDevices?.() ?? [])
    ]
  }

  nextPendingExpiry(): number | null {
    const now = (this.options.now ?? Date.now)()
    let next: number | null = null
    for (const device of this.relayClients()) {
      const expiresAt = device.relayBinding?.inviteExpiresAt
      if (expiresAt && expiresAt > now && (next === null || expiresAt < next)) {
        next = expiresAt
      }
    }
    return next
  }
}
