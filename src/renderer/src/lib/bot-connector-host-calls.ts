// A host's GitHub setup (`bots.github/links/connect.*`), run on that host as
// its own Orca account: this app's runtime for its own bots, a paired server's for the server's.
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'
import {
  BOT_SLACK_DESKTOP_ERRORS,
  type BotSlackResult
} from '../../../shared/connector-bot-slack-contract'
import type {
  ConnectorGitHubState,
  ConnectorGitHubUsersResponse
} from '../../../shared/connector-bot-github-contract'
import type { ConnectorConnectSource } from '../../../shared/connectors/connector-cloud-contract'
import type {
  ConnectorLinkKey,
  ConnectorLinksResponse
} from '../../../shared/connectors/connector-links-contract'
import type { ConnectorConnectRedeem } from '../../../../cloud/packages/connector-contract/src/connect-messages'
import { botHostTarget } from './bot-hosts'

/** A trip's end: the linked account, or null when it ends at "Open Orca" and its deep link redeems. */
export type ConnectorTripResult = BotSlackResult<ConnectorConnectRedeem | null>
export type ConnectorTripWait =
  | { state: 'waiting' }
  | { state: 'done'; result: ConnectorTripResult }

// A wait slice is 45 s on the host; the call allows for the trip there and back.
const TRIP_WAIT_TIMEOUT_MS = 60_000
export const CONNECTOR_TRIP_EXPIRED = 'expired'
export const CONNECTOR_TRIP_CANCELLED = 'cancelled'

/** An unreachable host, or one too old to have the method, reads as the cloud's plain failure. */
function call<T>(
  hostId: ExecutionHostId,
  method: string,
  params?: unknown,
  timeoutMs?: number,
  scope?: { expectedEnvironmentPairingRevision?: number }
): Promise<BotSlackResult<T>> {
  return callRuntimeRpc<BotSlackResult<T>>(botHostTarget(hostId), method, params, {
    timeoutMs,
    ...scope
  }).catch(() => ({
    ok: false,
    error: BOT_SLACK_DESKTOP_ERRORS.failed
  }))
}

export function botGitHubCalls(hostId: ExecutionHostId) {
  return {
    state: () => call<ConnectorGitHubState>(hostId, 'bots.github.state'),
    users: (args: { query: string }) =>
      call<ConnectorGitHubUsersResponse>(hostId, 'bots.github.users', args),
    /** `userId`: one linked GitHub user; none unlinks them all, as an older host does. */
    unlink: (args: { userId?: string } = {}) => call<undefined>(hostId, 'bots.github.unlink', args),
    setDefaultBot: (args: { botId: string | null; userId?: string }) =>
      call<undefined>(hostId, 'bots.github.setDefaultBot', args)
  }
}

export function connectorLinksCalls(hostId: ExecutionHostId) {
  return {
    list: () => call<ConnectorLinksResponse>(hostId, 'bots.links.list'),
    unlink: (link: ConnectorLinkKey) => call<undefined>(hostId, 'bots.links.unlink', link)
  }
}

export function connectorTripCalls(
  hostId: ExecutionHostId,
  source: ConnectorConnectSource,
  expectedEnvironmentPairingRevision?: number
) {
  const scope =
    expectedEnvironmentPairingRevision === undefined
      ? undefined
      : { expectedEnvironmentPairingRevision }
  return {
    /** The page to open once the host listens for its return; `addAccess` comes back from a host
     *  that has it. */
    start: (switchAccount: boolean, addAccess?: { workspace?: string }, returnTo?: 'client') =>
      call<{ tripId: string; authorizeUrl: string; addAccess?: true }>(
        hostId,
        'bots.connect.start',
        {
          source,
          switchAccount,
          ...(addAccess ? { addAccess } : {}),
          ...(returnTo ? { returnTo } : {})
        },
        undefined,
        scope
      ),
    /** One slice of waiting for the trip's end. */
    wait: (tripId: string): Promise<ConnectorTripWait> =>
      callRuntimeRpc<ConnectorTripWait>(
        botHostTarget(hostId),
        'bots.connect.wait',
        { tripId },
        { timeoutMs: TRIP_WAIT_TIMEOUT_MS, ...scope }
      ),
    cancel: () =>
      (scope
        ? callRuntimeRpc(botHostTarget(hostId), 'bots.connect.cancel', { source }, scope)
        : callRuntimeRpc(botHostTarget(hostId), 'bots.connect.cancel', { source })
      ).catch(() => {}),
    redeem: (result: string) =>
      call<ConnectorConnectRedeem>(
        hostId,
        'bots.connect.redeem',
        { source, result },
        undefined,
        scope
      )
  }
}

/** Follows the host's wait slices while this window still owns the trip. */
export async function waitForConnectorTrip(
  calls: ReturnType<typeof connectorTripCalls>,
  tripId: string,
  isCurrent: () => boolean,
  until: number
): Promise<ConnectorTripResult> {
  while (isCurrent()) {
    const waited = await calls.wait(tripId).catch(() => null)
    if (waited?.state === 'done') {
      return waited.result
    }
    if (Date.now() > until) {
      return { ok: false, error: CONNECTOR_TRIP_EXPIRED }
    }
    if (!waited) {
      // The host keeps the trip during a dropped connection.
      await new Promise((resolve) => setTimeout(resolve, 2_000))
    }
  }
  return { ok: false, error: CONNECTOR_TRIP_CANCELLED }
}
