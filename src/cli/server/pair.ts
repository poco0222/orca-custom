import type { CommandHandler } from '../dispatch/dispatch'
import { getOptionalStringFlag } from '../arguments/flags'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import type { RuntimeClient } from '../runtime/client'
import {
  PAIRING_LIST_DEVICES_METHOD,
  PAIRING_REVOKE_DEVICE_METHOD,
  type PairingListDevicesResult,
  type PairingRevokeDeviceResult
} from '../../shared/remote-runtime/pairing/pairing-device-admin-contract'
import { escapeTerminalControlCharacters } from '../../shared/terminal/output/terminal-control-character-escape'

function formatPairingDevices({ devices }: PairingListDevicesResult): string {
  if (devices.length === 0) {
    return 'No paired devices or access links.'
  }
  return devices
    .map(({ deviceId, name, scope, pairedAt, lastSeenAt }) => {
      const kind = scope === 'mobile' ? 'Mobile' : 'Remote Orca'
      const label = escapeTerminalControlCharacters(name, true)
      const id = escapeTerminalControlCharacters(deviceId, true)
      const created = new Date(pairedAt).toJSON() ?? 'Unknown'
      const seen = lastSeenAt === null ? 'Never' : (new Date(lastSeenAt).toJSON() ?? 'Unknown')
      return `${id}  ${label} (${kind})  ${lastSeenAt === null ? 'Created' : 'Paired'} ${created}  Last seen ${seen}`
    })
    .join('\n')
}

function requirePairingOwner(client: RuntimeClient): void {
  if (client.isRemote) {
    throw new RuntimeClientError(
      'forbidden',
      'Run this command in a shell on the server as the user running Orca. An SSH shell works. Use --environment local on the server to override a paired selection.'
    )
  }
}

export const PAIR_HANDLERS: Record<string, CommandHandler> = {
  'pair devices': async ({ client, json }) => {
    requirePairingOwner(client)
    const response = await client.call<PairingListDevicesResult>(PAIRING_LIST_DEVICES_METHOD)
    printResult(response, json, formatPairingDevices)
  },
  'pair revoke': async ({ client, flags, json }) => {
    const deviceId = getOptionalStringFlag(flags, 'device-id')
    if (!deviceId) {
      throw new RuntimeClientError('invalid_argument', 'Usage: orca pair revoke <id>')
    }
    requirePairingOwner(client)
    const response = await client.call<PairingRevokeDeviceResult>(PAIRING_REVOKE_DEVICE_METHOD, {
      deviceId
    })
    if (response.result.status === 'not_found') {
      throw new RuntimeClientError(
        'device_not_found',
        'No device or access link has that ID. Run `orca pair devices` to list IDs.'
      )
    }
    if (response.result.status === 'cleanup_failed') {
      throw new RuntimeClientError(
        'device_revoke_failed',
        'Could not finish revoking access. Retry the command.'
      )
    }
    printResult(
      response,
      json,
      () => `Revoked access for ${escapeTerminalControlCharacters(deviceId, true)}.`
    )
  }
}
