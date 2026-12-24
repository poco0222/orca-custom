import { defineMethod, type RpcContext } from '../../core'
import { MOBILE_RELAY_HOSTS_LIST_METHOD } from '../../../../../shared/remote-runtime/relay/mobile-relay-hosts-contract'
import { MOBILE_RELAY_HOST_ROWS_CHANGED_EVENT_RUNTIME_CAPABILITY } from '../../../../../shared/remote-runtime/relay/mobile-desktop-relay-contract'
import type { RelayPhoneReader } from '../../../mobile-desktop-relay/mobile-relay-host-rows-announcer'

// Holds a watch for this client until it disconnects; a client that can't hear the events costs none.
function capableReader(ctx: RpcContext, key: string): RelayPhoneReader | undefined {
  const { connectionId, runtime } = ctx
  return connectionId &&
    ctx.clientCapabilities?.includes(MOBILE_RELAY_HOST_ROWS_CHANGED_EVENT_RUNTIME_CAPABILITY)
    ? {
        connectionId,
        // A client that left while the read awaited is already cleaned up, so it releases now.
        onClose: (release) =>
          ctx.signal?.aborted
            ? release()
            : runtime.registerSubscriptionCleanup(`${key}:${connectionId}`, release, connectionId)
      }
    : undefined
}

export const MOBILE_RELAY_HOSTS_METHODS = [
  defineMethod({
    name: MOBILE_RELAY_HOSTS_LIST_METHOD,
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) =>
      (await ctx.mobileRelayHosts?.list(capableReader(ctx, 'relay-host-list'))) ?? { hosts: [] }
  })
]
