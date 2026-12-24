import { formatDeviceKeyFingerprint } from '../runtime/rpc/server/pairing/device-key-fingerprint'
import { usesLegacyE2EE } from '../runtime/rpc/server/pairing/device-sighting'
import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from './lazy-ipc-handle-group'
import type { RuntimeAccessGrant } from '../../shared/remote-runtime/host-catalog/runtime-access-grants'
import {
  isSupersededMobileTokenRow,
  type DeviceEntry
} from '../runtime/rpc/server/pairing/device-entry'
import type { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import { usesOlderPairingMethod } from '../runtime/rpc/server/pairing/pairing-ticket-exchange'

function toRuntimeAccessGrant(
  device: DeviceEntry,
  devices: readonly DeviceEntry[]
): RuntimeAccessGrant {
  return {
    deviceId: device.deviceId,
    name: device.name,
    createdAt: device.pairedAt,
    lastSeenAt: device.lastSeenAt > 0 ? device.lastSeenAt : null,
    usesLegacyEncryption: usesLegacyE2EE(device),
    ...(usesOlderPairingMethod(device, devices) ? { olderPairingMethod: true as const } : {})
  }
}

export function registerMobileHandlers(
  rpcServer: OrcaRuntimeRpcServer,
  ipc: IpcHandleRegistrar = ipcMain
): void {
  ipc.handle('mobile:listDevices', () => {
    const registry = rpcServer.getDeviceRegistry()
    if (!registry) {
      return { devices: [] }
    }
    const all = registry.listDevices({ fresh: true })
    return {
      devices: all
        .filter((d) => d.scope === 'mobile' && !isSupersededMobileTokenRow(d, all))
        .map((d) => {
          const keyFingerprint = formatDeviceKeyFingerprint(d.devicePublicKeyB64)
          return {
            deviceId: d.deviceId,
            name: d.name,
            pairedAt: d.pairedAt,
            lastSeenAt: d.lastSeenAt,
            usesLegacyEncryption: usesLegacyE2EE(d),
            ...(usesOlderPairingMethod(d, all) ? { olderPairingMethod: true as const } : {}),
            ...(keyFingerprint ? { keyFingerprint } : {})
          }
        })
    }
  })

  ipc.handle('mobile:listRuntimeAccessGrants', () => {
    const registry = rpcServer.getDeviceRegistry()
    if (!registry) {
      return { grants: [] }
    }
    // Runtime links are bearer credentials immediately, so unconnected grants must remain revocable.
    const all = registry.listDevices({ fresh: true })
    return {
      grants: all
        // A relayed client's child is its desktop's to manage, and goes with that desktop's grant.
        .filter((d) => d.scope === 'runtime' && d.parentDeviceId === undefined)
        .sort((a, b) => b.pairedAt - a.pairedAt)
        .map((d) => toRuntimeAccessGrant(d, all))
    }
  })

  ipc.handle('mobile:revokeDevice', async (_event, args: { deviceId: string }) => {
    const registry = rpcServer.getDeviceRegistry()
    if (!registry) {
      return { revoked: false }
    }
    const revoked = await rpcServer.revokeMobileDevice(args.deviceId)
    if (
      !revoked &&
      !registry.listDevices({ fresh: true }).some((device) => device.deviceId === args.deviceId) &&
      registry.isReadable()
    ) {
      return { revoked: false, alreadyRevoked: true }
    }
    return { revoked }
  })

  ipc.handle('mobile:revokeRuntimeAccess', (_event, args: { deviceId: string }) => {
    const registry = rpcServer.getDeviceRegistry()
    if (!registry) {
      return { revoked: false }
    }
    const revoked = rpcServer.revokeRuntimeAccess(args.deviceId)
    if (
      !revoked &&
      !registry.listDevices({ fresh: true }).some((device) => device.deviceId === args.deviceId) &&
      registry.isReadable()
    ) {
      return { revoked: false, alreadyRevoked: true }
    }
    return { revoked }
  })
}
