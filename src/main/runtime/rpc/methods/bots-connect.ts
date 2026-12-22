// `bots.connect.*`: "Connect GitHub" in one trip, run on this host as its own Orca
// account. The client opens the page this answers (for a server, in the server's own browser session,
// so the return reaches this host's loopback), then waits here for the trip's end.
import {
  ConnectorConnectCancel,
  ConnectorConnectRedeemParams,
  ConnectorConnectStart,
  ConnectorConnectWait
} from '../../../../shared/rpc-contract/bots-connector-setup-params'
import {
  cancelConnectorConnect,
  redeemConnectorFallback
} from '../../../connector-cloud/connector-connect'
import {
  startConnectorTrip,
  waitConnectorTrip
} from '../../../connector-cloud/connector-connect-trips'
import { CONNECTOR_CONNECT_CODE_PATTERN } from '../../../../../cloud/packages/connector-contract/src/connect-messages'
import type { ConnectorConnectSource } from '../../../../shared/connectors/connector-cloud-contract'
import { defineMethod, InvalidArgumentError } from '../core'
import type { RpcContext } from '../core'
import type { BotSlackResult } from '../../../../shared/connector-bot-slack-contract'
import {
  withBotsCloudClient,
  type BotsCloudClient
} from '../../../connector-cloud/bots-cloud-client'

/** Runs `run` with this host's cloud client, as the host's own Orca account. */
export function withHostCloudClient<T>(
  context: RpcContext,
  run: (client: BotsCloudClient) => Promise<BotSlackResult<T>>
): Promise<BotSlackResult<T>> {
  context.runtime.bots.assertEnabled()
  return withBotsCloudClient(context.runtime.getConnectorCloud(), run)
}

function assertConnectSourceAllowed(source: ConnectorConnectSource): void {
  if (source !== 'github') {
    throw new InvalidArgumentError('Only GitHub connections are supported.')
  }
}

export const BOT_CONNECT_METHODS = [
  defineMethod({
    name: 'bots.connect.start',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: ConnectorConnectStart,
    handler: async ({ source, switchAccount, addAccess, returnTo }, context) => {
      assertConnectSourceAllowed(source)
      return withHostCloudClient(context, (client) =>
        startConnectorTrip(source, client, {
          switchAccount,
          ...(source === 'github' && addAccess ? { addAccess } : {}),
          ...(returnTo ? { returnTo } : {})
        })
      )
    }
  }),
  defineMethod({
    name: 'bots.connect.wait',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: ConnectorConnectWait,
    handler: async ({ tripId }, context) => waitConnectorTrip(tripId, context.signal)
  }),
  defineMethod({
    name: 'bots.connect.cancel',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: ConnectorConnectCancel,
    handler: async ({ source }) => {
      assertConnectSourceAllowed(source)
      cancelConnectorConnect(source)
      return { cancelled: true }
    }
  }),
  defineMethod({
    name: 'bots.connect.redeem',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: ConnectorConnectRedeemParams,
    handler: async ({ source, result }, context) => {
      assertConnectSourceAllowed(source)
      if (!CONNECTOR_CONNECT_CODE_PATTERN.test(result)) {
        throw new InvalidArgumentError('That is not an Orca connect link.')
      }
      return withHostCloudClient(context, (client) =>
        redeemConnectorFallback(source, client, result)
      )
    }
  })
]
