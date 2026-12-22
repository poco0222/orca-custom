// The Connect card a bot asks for with `orca bot connectors --offer`: connects in one click, and reads
// Connected however the connector got added, with the action that adds access to it.
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useCardBot } from '@/lib/bot-catalog'
import { useBotGitHub } from '@/lib/bot-github-state'
import { connectorDescription } from '../bots/bot-connector-descriptions'
import { BotAppBrandLogo } from '../bots/apps/BotAppBrandLogo'
import { BOT_CONNECTORS, connectorAddAccessLabel, connectorAdded } from '../bots/bot-connectors'
import { startConnectorSetup } from '../bots/start-connector-setup'
import type { Bot } from '../../../../shared/bot-types'
import type { ConnectorOffer } from '../../../../shared/bots/bot-connector-offer'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import {
  NativeChatCardActions,
  NativeChatCardFrame,
  NativeChatCardStatus
} from './NativeChatCardFrame'
import { NativeChatOfferActions, useNativeChatOffer } from './NativeChatOfferActions'
import { notReaching, ServerSignInOffer, SignInOffer } from './NativeChatSignInOffer'
import { OrcaCloudSignInLine, orcaCloudSignInReason } from '../bots/orca-cloud-sign-in'
import { useOrcaCloudNeedsSignIn } from '../bots/orca-cloud-signed-out'
import { BotConnectorsHostNotice, useServerNoticeState } from '../bots/BotConnectorsHostNotice'
import { useBotHostLabel } from '../bots/use-bot-host-label'
import { GhSignedOutLine, useGhSignedOutHost } from '../bots/github/GhSignedOutLine'

type OfferProps = {
  bot: Bot
  offer: ConnectorOffer & { source: 'github' }
  messageId: string
  /** Why a connected source's events still don't reach the bot (its host's sign-in), and its fix. */
  pause?: React.ReactNode
}

/** The bot's orgs, by name, as far as they are known yet. */
function GitHubOffer(props: OfferProps): React.JSX.Element {
  const view = useBotGitHub(props.bot.hostId)
  const ghHost = useGhSignedOutHost(props.bot.hostId, view)
  const removed = props.bot.github?.removedInstallationIds ?? []
  const names =
    props.bot.github && view.status === 'ready'
      ? view.github.installations
          .filter((entry) => !removed.includes(entry.installationId))
          .map((entry) => entry.accountLogin)
      : []
  return (
    <OfferCard
      {...props}
      names={names}
      note={ghHost ? <GhSignedOutLine host={ghHost} /> : undefined}
    />
  )
}

function OfferCard({
  bot,
  offer,
  messageId,
  names,
  pause,
  note
}: OfferProps & {
  names: readonly string[]
  /** In place of where it is connected, while something on its host keeps part of it from working. */
  note?: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const answering = useNativeChatOffer(bot.id, messageId)
  const connector = BOT_CONNECTORS.find((entry) => entry.id === offer.source)
  const wanted = offer.workspace?.toLowerCase()
  const connected = wanted
    ? names.some((name) => name.toLowerCase() === wanted)
    : connectorAdded(bot, offer.source)
  const label = connector?.label ?? offer.source
  // Connected, but its host's sign-in keeps the events away: never reads as done.
  const paused = connected && pause != null
  const addsWorkspace = offer.workspace !== undefined && connectorAdded(bot, offer.source)
  const actionLabel = addsWorkspace
    ? t('components.native-chat.connectorOffer.addOrg', 'Add org')
    : t('components.native-chat.connectorOffer.connectService', 'Connect {{service}}', {
        service: label
      })
  const footer = connected ? (
    // Connected still adds access: more repositories or organizations.
    <NativeChatCardActions>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => startConnectorSetup(bot, offer.source)}
      >
        {connectorAddAccessLabel()}
      </Button>
    </NativeChatCardActions>
  ) : (
    <NativeChatOfferActions offer={answering}>
      <Button
        type="button"
        size="sm"
        onClick={() => startConnectorSetup(bot, offer.source, { workspace: offer.workspace })}
      >
        {actionLabel}
      </Button>
    </NativeChatOfferActions>
  )
  return (
    <NativeChatCardFrame
      avatar={
        <span className="mt-0.5">
          <BotAppBrandLogo app={connector ?? { id: offer.source }} />
        </span>
      }
      heading={t('components.native-chat.connectorOffer.heading', 'Connect a service')}
      status={
        paused ? (
          <NativeChatCardStatus tone="warning">
            {t('components.native-chat.connectorOffer.pausedStatus', 'Paused')}
          </NativeChatCardStatus>
        ) : connected ? (
          <NativeChatCardStatus tone="success">
            {t('components.native-chat.connectorOffer.connected', 'Connected')}
          </NativeChatCardStatus>
        ) : null
      }
      title={offer.workspace ? `${label} · ${offer.workspace}` : label}
      footer={footer}
    >
      {paused ? (
        <div className="mt-0.5">{pause}</div>
      ) : connected ? (
        (note ??
        (names.length > 0 ? (
          <p className="text-xs text-muted-foreground">
            {t('components.native-chat.connectorOffer.connectedIn', 'Connected in {{places}}', {
              places: names.join(', ')
            })}
          </p>
        ) : null))
      ) : (
        <>
          <p className="mt-0.5">{connectorDescription(offer.source)}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t(
              'components.native-chat.connectorOffer.githubAsYou',
              'It can also work in GitHub as you, through your gh login.'
            )}
          </p>
        </>
      )}
    </NativeChatCardFrame>
  )
}

/**
 * A server bot's connected source whose events don't reach it: the server's notice, or, when its link
 * to Orca Cloud is down with no notice of its own (refused, or stopped while signed in), why.
 */
function ServerOffer(props: OfferProps): React.JSX.Element {
  const t = useTranslate()
  const host = useBotHostLabel(props.bot.hostId)
  const { state, connector } = useServerNoticeState(props.bot.hostId, props.bot)
  // An older server's update notice doesn't mean its events stopped.
  const noticed = state !== null && state.kind !== 'update-needed'
  const linkDown = connector !== undefined && connector !== 'ok'
  const pause =
    host === null ? undefined : noticed ? (
      <BotConnectorsHostNotice bot={props.bot} />
    ) : linkDown ? (
      <p className="text-xs text-muted-foreground">{notReaching(props.bot.name, t)}</p>
    ) : undefined
  return <GitHubOffer {...props} pause={pause} />
}

/** This computer's bot while it isn't signed in to Orca Cloud: its events wait on this sign-in. */
function LocalOffer(props: OfferProps): React.JSX.Element {
  const needsSignIn = useOrcaCloudNeedsSignIn()
  return (
    <GitHubOffer
      {...props}
      pause={needsSignIn ? <OrcaCloudSignInLine text={orcaCloudSignInReason()} /> : undefined}
    />
  )
}

export function NativeChatConnectorOfferCard({
  offer,
  messageId,
  fallback
}: {
  offer: ConnectorOffer
  messageId: string
  /** The host's line, for a bot this window doesn't list. */
  fallback: string
}): React.JSX.Element {
  // The bot on the host this chat runs on: ids are random per host, so another host's may match.
  const { bot } = useCardBot(offer.botId)
  // Slack, Linear and Google offers in past chats keep the host's own line.
  if (!bot || (offer.source !== 'github' && offer.source !== 'webhook')) {
    return <p className="text-sm text-chat-foreground-faint">{fallback}</p>
  }
  if (offer.signIn || offer.source === 'webhook') {
    // Sign in here signs in only this desktop; another host's bot keeps the host's own line.
    return bot.hostId === LOCAL_EXECUTION_HOST_ID ? (
      <SignInOffer bot={bot} offer={offer} messageId={messageId} />
    ) : (
      <ServerSignInOffer bot={bot} offer={offer} messageId={messageId} fallback={fallback} />
    )
  }
  const props = { bot, offer: { ...offer, source: offer.source }, messageId }
  return bot.hostId === LOCAL_EXECUTION_HOST_ID ? (
    <LocalOffer {...props} />
  ) : (
    <ServerOffer {...props} />
  )
}
