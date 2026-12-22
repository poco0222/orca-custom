import type {
  ConnectorActionArgs,
  ConnectorActionVerb
} from '../../shared/connector-action-contract'
import {
  CONNECTOR_ACTIONS_PATH,
  ConnectorActionResponse
} from '../../shared/connector-action-contract'
import type {
  ConnectorConversation,
  ConnectorTurnFor
} from '../../shared/connectors/connector-cloud-contract'
import type { ConnectorResult } from './connector-cloud-request'
import type { ConnectorTransport } from './connector-machine'
import { gitHubTarget, postWithRetries, unsupportedConnector } from './connector-replies'

export type ConnectorActionRequest = {
  botId: string
  verb: ConnectorActionVerb
  ref?: string
  args: ConnectorActionArgs
  // The conversation the calling run answers, when it answers one: the cloud scopes to its workspace.
  conversation?: ConnectorConversation
  // The turn of it the run is in: only that turn acts as whoever started it.
  turnId?: number
  // Whom the run's turn acts for, so the cloud knows whom its Slack posts count as (bot-turn-for.ts).
  turnFor?: ConnectorTurnFor
}

/** One verb as a bot, retried on a busy or unreachable cloud (a set excepted); a post's postId makes its retry find the first. */
export async function postConnectorAction(
  transport: ConnectorTransport,
  request: ConnectorActionRequest,
  signal: AbortSignal,
  random: () => number = Math.random,
  proceed?: () => boolean
): Promise<ConnectorResult<ConnectorActionResponse>> {
  const { ref, conversation, verb, args } = request
  if (
    (conversation && conversation.source !== 'github') ||
    (args.workspace !== undefined && !gitHubTarget(args.workspace)) ||
    (args.parent !== undefined && !gitHubTarget(args.parent)) ||
    ['pin', 'canvas', 'list', 'scheduled'].includes(verb) ||
    (ref !== undefined
      ? !gitHubTarget(ref)
      : !conversation && verb !== 'capabilities' && verb !== 'places')
  ) {
    return unsupportedConnector
  }
  const call = {
    path: CONNECTOR_ACTIONS_PATH,
    body: { v: 1, ...request },
    schema: ConnectorActionResponse
  }
  // A set whose answer was lost may have changed the issue; sending it again could undo a change made since.
  const answer = await (request.verb === 'set'
    ? transport.call(call.path, call.body, call.schema, { signal })
    : postWithRetries(transport, call, signal, random, proceed))
  if (answer.ok && answer.value.ok && ['capabilities', 'places', 'find'].includes(verb)) {
    const { result } = answer.value
    for (const key of ['sources', 'workspaces', 'matches']) {
      const entries = result[key]
      if (Array.isArray(entries)) {
        result[key] = entries.filter(
          (entry) =>
            entry &&
            typeof entry === 'object' &&
            (key === 'matches'
              ? typeof entry.ref === 'string' && entry.ref.startsWith('github:')
              : entry.source === 'github')
        )
      }
    }
  }
  return answer
}
