import {
  cloudConversation,
  type ConnectorCloudFeature
} from '../../../../shared/connectors/connector-cloud-contract'
import { ConnectorAct } from '../../../../shared/rpc-contract/connectors/connector-params'
import { botOfSession } from '../../../bots/bot-session-tabs'
import {
  LOOK_AROUND_REFUSAL,
  lookAroundConnectorVerbAllowed,
  REPLY_ONLY_REFUSAL
} from '../../../bots/bot-look-around-policy'
import { postConnectorAction } from '../../../connector-cloud/connector-actions'
import { gitHubTarget } from '../../../connector-cloud/connector-replies'
import { chatPaneKey } from '../../../external-conversations/external-conversation-chat'
import { defineMethod, type RpcContext } from '../core'
import type { z } from 'zod'
import type { BotActingTurn } from '../../../bots/bot-request-asker'
import { botTurnFor } from '../../../bots/bot-turn-for'
import { sessionCallerOf } from '../../orchestration/addressing/orchestration-caller-identity'
import { noteBotRequestPost } from './orchestration/messaging/bot-request-outcome'
import { connectorPostAttempts } from '../../../external-conversations/connector-post-attempts'
import { orcaSignInServer } from '../../../bots/orca-sign-in-server'
import { ConnectorActError } from './connector-act-error'
import {
  hostNotSignedIn,
  orcaCloudNeedsSignIn,
  serverSignInSteps,
  type OrcaSignInServer
} from '../../../../shared/bots/host-orca-sign-in'

export { ConnectorActError } from './connector-act-error'

/** The host signed out of Orca, for the bot to relay: a headless server names itself and how it signs in. */
function signedOutError(host: { server: OrcaSignInServer; botName: string }): ConnectorActError {
  const steps = serverSignInSteps(host.server, host.botName, 'bot')
  return new ConnectorActError(
    'connector_not_connected',
    steps
      ? `${hostNotSignedIn(host.server)}, so it can't reach Orca Cloud. ${steps} Then try again.`
      : `${hostNotSignedIn(host.server)}: sign in to Orca Cloud on this computer, then try again.`
  )
}

/** A cloud failure in words; only an answer that never came is "didn't answer". */
export function actFailure(
  verb: string,
  ref: string | undefined,
  failure: { status: number | null; error: string | null; sessionRefused?: true },
  host: { server: OrcaSignInServer; botName: string }
): ConnectorActError {
  // Signed out, or a sign-in the connector-token route still refused after the session refresh.
  if (failure.sessionRefused || (failure.status === 401 && failure.error === 'signed_out')) {
    return signedOutError(host)
  }
  if (failure.status === null || failure.status >= 500 || failure.status === 429) {
    if (verb === 'set') {
      return new ConnectorActError(
        'connector_set_unknown',
        `Orca Cloud didn't answer, so the change may have been made. Read ${ref ?? 'the issue'} before trying again.`
      )
    }
    // A reply's files may have been queued too: a retry under new ids would post them twice.
    if (verb === 'post' || verb === 'attach' || verb === 'reply') {
      return new ConnectorActError(
        'connector_post_unknown',
        `Orca Cloud didn't answer, so the ${verb === 'post' ? 'post' : 'file'} may have gone. Read ${ref ?? (verb === 'reply' ? 'the thread that woke you' : 'the place')} before trying again.`
      )
    }
    return new ConnectorActError(
      'connector_unavailable',
      verb === 'edit' || verb === 'delete'
        ? `Orca Cloud didn't answer, so the ${verb} may have gone through. Read ${ref ?? 'the message'} before trying again.`
        : "Orca Cloud didn't answer; nothing was done. Try again in a moment."
    )
  }
  if (failure.status === 404 && failure.error === 'unknown_bot') {
    return new ConnectorActError(
      'bot_not_in_cloud',
      "This bot isn't on Orca Cloud from this machine yet: connect it to GitHub, or wait a moment after connecting it."
    )
  }
  const reason = failure.error ?? `HTTP ${failure.status}`
  return failure.status === 400
    ? new ConnectorActError(
        'connector_invalid_request',
        `Orca Cloud refused the request (${reason}).`
      )
    : new ConnectorActError('connector_refused', `Orca Cloud refused it (${reason}).`)
}

/** `turn`: the chat's running turn when the caller already read it, so it is not read again. */
export async function actAsBot(
  { sessionId, verb, ref, args }: z.infer<typeof ConnectorAct>,
  context: RpcContext,
  turn?: BotActingTurn
) {
  const { runtime } = context
  const bot = runtime.bots.enabled() ? botOfSession(runtime.bots, sessionId) : null
  if (!bot) {
    throw new ConnectorActError(
      'not_a_bot_session',
      "This isn't a bot's chat. Connector actions act as a bot: run them from a bot's chat or one of its automation runs."
    )
  }
  if (runtime.lookAround.botOfTidyUp(sessionId)) {
    throw new ConnectorActError('look_around_reads_only', REPLY_ONLY_REFUSAL)
  }
  if (runtime.lookAround.botOfLook(sessionId) && !lookAroundConnectorVerbAllowed(verb, args)) {
    throw new ConnectorActError('look_around_reads_only', LOOK_AROUND_REFUSAL)
  }
  if (
    args.card ||
    args.choices ||
    args.clearChoices ||
    args.postAt !== undefined ||
    ['pin', 'canvas', 'list', 'scheduled'].includes(verb) ||
    (ref !== undefined && !gitHubTarget(ref))
  ) {
    throw new ConnectorActError(
      'connector_invalid_request',
      'Only GitHub connector actions are supported.'
    )
  }
  const cloud = runtime.getConnectorCloud()
  const features = cloud?.cloudFeatures()
  const cloudStatus = cloud?.status()
  // Signed out, or a sign-in Orca Cloud refused after its hello (features stay cached): say so, and
  // on a headless server how it signs in, before calling a cloud that would refuse it.
  if (orcaCloudNeedsSignIn(cloudStatus)) {
    throw signedOutError({ server: orcaSignInServer(runtime), botName: bot.name })
  }
  if (!cloud || !features) {
    if (cloudStatus === 'ok' && cloud?.isIdle()) {
      throw new ConnectorActError(
        'connector_not_connected',
        'No bot on this host is connected to GitHub yet. Run `orca bot connectors --offer github` to link one.'
      )
    }
    throw new ConnectorActError(
      'connector_not_connected',
      "Orca isn't connected to Orca Cloud: sign in to Orca Cloud and connect a bot to GitHub, then try again."
    )
  }
  if (!features.has('actions' satisfies ConnectorCloudFeature)) {
    throw new ConnectorActError(
      'cloud_lacks_actions',
      "Orca Cloud doesn't take connector actions yet. Update Orca and try again later."
    )
  }
  if (verb === 'places' && !features.has('places' satisfies ConnectorCloudFeature)) {
    throw new ConnectorActError(
      'cloud_lacks_places',
      "Orca Cloud can't list the bot's workspaces yet. Update Orca and try again."
    )
  }
  if (verb === 'post' && args.title && !features.has('create' satisfies ConnectorCloudFeature)) {
    throw new ConnectorActError(
      'cloud_lacks_create',
      "Orca Cloud can't make issues yet. Say what the issue should be instead, and try again after Orca Cloud updates."
    )
  }
  if (verb === 'set' && !features.has('set' satisfies ConnectorCloudFeature)) {
    throw new ConnectorActError(
      'cloud_lacks_set',
      "Orca Cloud can't change issues yet. Say what should change instead, and try again after Orca Cloud updates."
    )
  }
  if (args.search && !features.has('find.search' satisfies ConnectorCloudFeature)) {
    throw new ConnectorActError(
      'cloud_lacks_search',
      "Orca Cloud can't search yet. Try a GitHub repository link."
    )
  }
  if ((args.stage || args.files) && !features.has('reply.files' satisfies ConnectorCloudFeature)) {
    throw new ConnectorActError(
      'cloud_lacks_reply_files',
      "Orca Cloud can't post several files in one reply yet; each file goes as its own message."
    )
  }
  // A file's bytes go straight between the CLI and the source; an older cloud took them inline.
  if (
    (args.upload || args.stream || (verb === 'attach' && args.files)) &&
    !features.has('files.direct' satisfies ConnectorCloudFeature)
  ) {
    throw new ConnectorActError(
      'cloud_lacks_direct_files',
      "Orca Cloud can't take files from this version of Orca yet; nothing was sent. Try again after Orca Cloud updates."
    )
  }
  const signal = context.signal ?? new AbortController().signal
  const target = runtime.getExternalConversationSeam()?.replyTarget(chatPaneKey(sessionId))
  const conversation = target ? cloudConversation(target.key) : null
  const staging = args.upload !== undefined || args.stage === true
  if (
    (target && conversation?.source !== 'github') ||
    (!ref && !conversation && verb !== 'places' && verb !== 'capabilities')
  ) {
    throw new ConnectorActError(
      'connector_invalid_request',
      'A GitHub conversation or reference is required.'
    )
  }
  const actsFor = await botTurnFor(
    runtime,
    sessionId,
    { verifiedSessionId: sessionCallerOf(context.orchestrationCaller)?.sessionId },
    turn
  )
  // A post (its words, or a file and its comment) shows another Orca bot whom its turn acts for.
  // Any other verb says only owner: the cloud believes a host's other answer over its own record.
  const turnFor =
    verb === 'post' || verb === 'reply' || verb === 'attach' || actsFor === 'owner'
      ? actsFor
      : undefined
  // Only a post into the thread the chat answers is its own answer; one elsewhere is other work,
  // and a staged file hasn't posted yet.
  const intoThread =
    !staging &&
    (verb === 'reply' || ((verb === 'post' || verb === 'attach') && !ref && conversation !== null))
  const refused = intoThread
    ? connectorPostAttempts.attempted(chatPaneKey(sessionId), args.postId, target?.key.externalId)
    : () => {}
  const answer = await postConnectorAction(
    cloud,
    {
      botId: bot.id,
      verb,
      ...(ref ? { ref } : {}),
      args,
      ...(conversation ? { conversation } : {}),
      ...(conversation && target?.turnId != null ? { turnId: target.turnId } : {}),
      ...(turnFor ? { turnFor } : {})
    },
    signal
  )
  // Refused outright, by the source or the cloud: nothing reached the thread. An uncertain post
  // may have, so it stays counted.
  const certain = answer.ok
    ? !answer.value.ok && answer.value.refusal !== 'post_uncertain'
    : answer.status !== null && answer.status < 500 && answer.error !== 'post_uncertain'
  if (certain) {
    refused()
  }
  if (!answer.ok) {
    throw actFailure(verb, ref, answer, {
      server: orcaSignInServer(runtime),
      botName: bot.name
    })
  }
  if (verb === 'post' && answer.value.ok) {
    // Before the bot's next command, so a reply right after it knows the answer is already posted.
    await noteBotRequestPost(runtime, sessionId, ref).catch((error: unknown) =>
      console.warn('[bots] could not note a post for a bot request', error)
    )
  }
  // A reply lands in the conversation that woke the run, which the bot names as Orca does.
  return verb === 'reply' && answer.value.ok && target
    ? { ...answer.value, result: { ...answer.value.result, place: target.place } }
    : answer.value
}

// `orca bot connectors` and `orca bot reply --react`: the calling chat names its bot; the cloud acts as it.
export const CONNECTOR_ACT_METHOD = defineMethod({
  name: 'connector.act',
  permission: 'workspace',
  share: 'not-shared',
  params: ConnectorAct,
  handler: (params, context) => actAsBot(params, context)
})
