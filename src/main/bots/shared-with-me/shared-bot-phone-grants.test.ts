import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { RuntimeRpcResponse } from '../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { SharedBotHostStore, type SharedBotHostEntry } from './shared-bot-host-store'
import { SharedBotPhoneGrants } from './shared-bot-phone-grants'
import type { SharedBotLink } from './shared-bot-pairing'

const HOST_KEY = `${'A'.repeat(43)}=`
const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })))

const entry: SharedBotHostEntry = {
  shareId: 'share-1',
  environmentId: 'env-1',
  botId: 'bot-1',
  botName: 'Ivy',
  ownerName: 'Jinwoo Hong',
  deviceKey: { publicKeyB64: 'd', secretKeyB64: 'd' },
  sealKey: { publicKeyB64: 's', secretKeyB64: 's' },
  offer: {
    v: 1,
    relay: {
      v: 1,
      directorUrl: 'https://director.example',
      cellUrl: 'https://cell.example',
      assignmentEpoch: 1,
      relayHostId: 'AbCdEf0123_-xyZ9',
      inviteToken: 'i'.repeat(43),
      e2eeFraming: 2,
      inviteExpiresAt: 0
    },
    hostPublicKeyB64: HOST_KEY,
    deviceId: 'computer-1',
    botId: 'bot-1'
  },
  held: [],
  phones: [{ phoneDeviceId: 'phone-a', hostDeviceId: 'phone-key-2' }]
}

function grants(revoked = true) {
  const dir = mkdtempSync(join(tmpdir(), 'shared-bot-phones-'))
  dirs.push(dir)
  const store = new SharedBotHostStore(dir)
  store.put(entry)
  let link: SharedBotLink = 'live'
  const asked: [string, unknown][] = []
  const phones = new SharedBotPhoneGrants({
    store,
    reach: async () => link,
    request: async (_entry, method, params): Promise<RuntimeRpcResponse<unknown>> => {
      asked.push([method, params])
      return { id: method, ok: true, result: { revoked }, _meta: { runtimeId: 'host' } }
    }
  })
  return { store, phones, asked, setLink: (next: SharedBotLink) => (link = next) }
}

describe('legacy shared bot phone keys', () => {
  it('keeps an unconfirmed revocation queued after a successful RPC response', async () => {
    const { phones, store } = grants(false)
    await phones.forgetPhone('phone-a')
    expect(store.get('share-1')?.phones).toEqual([
      { phoneDeviceId: 'phone-a', hostDeviceId: 'phone-key-2', removed: true }
    ])
    await store.flushed()
  })

  it('retries revocation when the host comes back online', async () => {
    const { phones, store, asked, setLink } = grants()
    setLink('offline')
    await phones.forgetPhone('phone-a')
    expect(store.get('share-1')?.phones).toEqual([
      { phoneDeviceId: 'phone-a', hostDeviceId: 'phone-key-2', removed: true }
    ])

    setLink('live')
    await phones.endRemoved('share-1')
    expect(asked.at(-1)).toEqual(['botShare.revokePhone', { deviceId: 'phone-key-2' }])
    expect(store.get('share-1')?.phones).toEqual([])
    await store.flushed()
  })
})
