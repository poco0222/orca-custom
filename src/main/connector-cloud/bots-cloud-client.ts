import { z } from 'zod'
import {
  BOT_SLACK_DESKTOP_ERRORS,
  type ConnectorBotSlackAppResponse,
  type ConnectorBotSlackHandOffResponse,
  type ConnectorBotSlackMembersResponse,
  type ConnectorBotSlackPostAsResponse,
  type ConnectorBotSlackStateResponse,
  type BotSlackResult,
  type ConnectorBotAvatarRequest
} from '../../shared/connector-bot-slack-contract'
import type {
  ConnectorLinearMembersResponse,
  ConnectorLinearState
} from '../../shared/connector-bot-linear-contract'
import {
  BOT_GITHUB_OFF,
  ConnectorGitHubState,
  ConnectorGitHubUsersResponse
} from '../../shared/connector-bot-github-contract'
import { discordCloudClient, unsupported } from './connector-discord-cloud-client'
import type {
  ConnectorAccessRequest,
  ConnectorAccessRequestList
} from '../../shared/connector-bot-access-contract'
import {
  CONNECTOR_PATHS,
  type ConnectorConnectSource
} from '../../shared/connectors/connector-cloud-contract'
import {
  type ConnectorConnectStart,
  type ConnectorConnectRedeem,
  ConnectorConnectRedeemRequestSchema,
  ConnectorConnectRedeemSchema,
  ConnectorConnectStartRequestSchema,
  ConnectorConnectStartSchema
} from '../../../cloud/packages/connector-contract/src/connect-messages'
import { botsCloudAnswer as answer, offAnswer } from './bots-cloud-answer'
import { connectorLinksClient } from './connector-links-cloud-client'
import type { ConnectorCloud } from './connector-cloud'
const gitHubAnswer = offAnswer(BOT_GITHUB_OFF)

export function botsCloudClient(cloud: Pick<ConnectorCloud, 'call'>) {
  return {
    // Older RPC callers keep their result types, but never initiate a connection.
    saveSlackGrant: unsupported<{ teamId: string }>,
    forgetSlackGrant: unsupported<undefined>,
    setUpSlackApp: unsupported<ConnectorBotSlackAppResponse>,
    setSlackPostAs: unsupported<ConnectorBotSlackPostAsResponse | undefined>,
    handOffSlackApp: unsupported<ConnectorBotSlackHandOffResponse>,
    redeemSlackHandOff: unsupported<ConnectorBotSlackAppResponse>,
    slackState: unsupported<ConnectorBotSlackStateResponse>,
    removeSlackApp: unsupported<undefined>,
    slackMembers: unsupported<ConnectorBotSlackMembersResponse>,
    linearState: unsupported<ConnectorLinearState>,
    unlinkLinear: unsupported<undefined>,
    linearMembers: unsupported<ConnectorLinearMembersResponse>,
    setLinearDefaultBot: unsupported<undefined>,
    setAvatar: async (botId: string, avatar: ConnectorBotAvatarRequest) =>
      answer(
        await cloud.call(
          `${CONNECTOR_PATHS.bots}/${encodeURIComponent(botId)}/avatar`,
          avatar,
          z.undefined(),
          { method: 'PUT' }
        )
      ),
    /** Starts the one-trip sign-in; it returns to `loopback` or, without one, to orca://<source>/link. */
    startConnect: async (
      source: ConnectorConnectSource,
      options: {
        loopback: { port: number; nonce: string } | null
        switchAccount: boolean
        loginKey?: string
        addAccess?: { workspace?: string }
      }
    ) =>
      source !== 'github'
        ? unsupported<ConnectorConnectStart>()
        : gitHubAnswer(
            await cloud.call(
              `${CONNECTOR_PATHS[source]}/connect`,
              // The contract's own check: a loopback whole or not at all, switchAccount only when set.
              ConnectorConnectStartRequestSchema.parse({
                v: 1,
                ...(options.loopback
                  ? { loopbackPort: options.loopback.port, loopbackNonce: options.loopback.nonce }
                  : {}),
                ...(options.switchAccount ? { switchAccount: true } : {}),
                ...(options.addAccess ? { addAccess: options.addAccess } : {})
              }),
              ConnectorConnectStartSchema
            )
          ),
    /** Spends the trip's one-time result and links its account, in one step. */
    redeemConnect: async (source: ConnectorConnectSource, result: string) =>
      source !== 'github'
        ? unsupported<ConnectorConnectRedeem>()
        : gitHubAnswer(
            await cloud.call(
              `${CONNECTOR_PATHS[source]}/connect/redeem`,
              ConnectorConnectRedeemRequestSchema.parse({ v: 1, result }),
              ConnectorConnectRedeemSchema
            )
          ),
    accessRequests: unsupported<ConnectorAccessRequestList>,
    redeemAccessRequest: unsupported<ConnectorAccessRequest>,
    decideAccessRequest: unsupported<undefined>,
    links: connectorLinksClient(cloud),
    githubState: async () =>
      gitHubAnswer(
        await cloud.call(`${CONNECTOR_PATHS.github}/state`, undefined, ConnectorGitHubState, {
          method: 'GET'
        })
      ),
    /** One linked GitHub user; none unlinks the account as an older cloud does. */
    unlinkGitHub: async (userId?: string) =>
      gitHubAnswer(
        await cloud.call(
          `${CONNECTOR_PATHS.github}/link${userId ? `?userId=${encodeURIComponent(userId)}` : ''}`,
          undefined,
          z.undefined(),
          { method: 'DELETE' }
        )
      ),
    githubUsers: async (query: string) =>
      gitHubAnswer(
        await cloud.call(
          `${CONNECTOR_PATHS.github}/users?q=${encodeURIComponent(query)}`,
          undefined,
          ConnectorGitHubUsersResponse,
          { method: 'GET' }
        )
      ),
    /** Null clears it, so a comment naming none asks which one; `userId` picks the linked user. */
    setGitHubDefaultBot: async (botId: string | null, userId?: string) =>
      gitHubAnswer(
        await cloud.call(
          `${CONNECTOR_PATHS.github}/default-bot`,
          userId ? { v: 1, botId, userId } : { v: 1, botId },
          z.undefined(),
          { method: 'PUT' }
        )
      ),
    ...discordCloudClient()
  }
}

export type BotsCloudClient = ReturnType<typeof botsCloudClient>

/** Runs `run` as the signed-in account; signed out, answers so without calling the cloud. */
export async function withBotsCloudClient<T>(
  cloud: Pick<ConnectorCloud, 'call'> | null,
  run: (client: BotsCloudClient) => Promise<BotSlackResult<T>>
): Promise<BotSlackResult<T>> {
  return cloud
    ? await run(botsCloudClient(cloud))
    : { ok: false, error: BOT_SLACK_DESKTOP_ERRORS.signedOut }
}
