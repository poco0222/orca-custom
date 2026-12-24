import type { RuntimeRpcResponse } from '../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { SharedBotHostEntry, SharedBotHostStore } from './shared-bot-host-store'
import type { SharedBotLink } from './shared-bot-pairing'

export type SharedBotPhoneGrantsDeps = {
  /** Loaded: every call here comes once the kept shares are (`sharedHostPhoneGrants`). */
  store: SharedBotHostStore
  /** The entry's link once any dial it can make has settled. */
  reach: (entry: SharedBotHostEntry) => Promise<SharedBotLink>
  request: (
    entry: SharedBotHostEntry,
    method: string,
    params: unknown
  ) => Promise<RuntimeRpcResponse<unknown>>
}

export class SharedBotPhoneGrants {
  constructor(private readonly deps: SharedBotPhoneGrantsDeps) {}
  async forgetPhone(phoneDeviceId: string): Promise<void> {
    const holding = this.deps.store
      .list()
      .filter((entry) =>
        entry.phones.some((phone) => phone.phoneDeviceId === phoneDeviceId && !phone.removed)
      )
    for (const entry of holding) {
      this.deps.store.put({
        ...entry,
        phones: entry.phones.map((phone) =>
          phone.phoneDeviceId === phoneDeviceId ? { ...phone, removed: true as const } : phone
        )
      })
    }
    await Promise.all(holding.map((entry) => this.endRemoved(entry.shareId)))
  }

  /** Ends each removed phone's key on the share's host while it is reached; kept for the next try. */
  async endRemoved(shareId: string): Promise<void> {
    const entry = this.deps.store.get(shareId)
    const removed = entry?.phones.filter((phone) => phone.removed) ?? []
    if (!entry || removed.length === 0 || (await this.deps.reach(entry)) !== 'live') {
      return
    }
    for (const phone of removed) {
      const ended = await this.deps
        .request(entry, 'botShare.revokePhone', { deviceId: phone.hostDeviceId })
        .catch(() => null)
      const current = this.deps.store.get(shareId)
      if (
        ended?.ok &&
        current &&
        ended.result &&
        typeof ended.result === 'object' &&
        (('revoked' in ended.result && ended.result.revoked === true) ||
          ('alreadyRevoked' in ended.result && ended.result.alreadyRevoked === true))
      ) {
        this.deps.store.put({
          ...current,
          phones: current.phones.filter((kept) => kept.hostDeviceId !== phone.hostDeviceId)
        })
      }
    }
  }
}
