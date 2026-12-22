import { useBotHostHas } from '@/lib/bot-host-status'
import { BOTS_CONNECTORS_RUNTIME_CAPABILITY } from '../../../../shared/bot-runtime-capabilities'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import type { ComponentType } from 'react'
import { Webhook } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { useBotGitHub } from '@/lib/bot-github-state'
import type { Bot } from '../../../../shared/bot-types'
import { GitHubIcon } from '../icons/GitHubIcon'
import { useWebhooksConnector } from './webhooks/use-webhooks-connector'

export type BotConnector = {
  id: 'github' | 'webhooks'
  label: string
  Icon: ComponentType<{ className?: string }>
  /** False shows the connector as "Coming soon"; see useBotConnectorAvailable for GitHub. */
  available: boolean
  /** link: an account the connector list links. chat: set up by asking the bot in its Chat. */
  add: 'link' | 'chat'
}

/** Where people can reach a bot, in the order every connector list shows them. */
export const BOT_CONNECTORS: readonly BotConnector[] = [
  { id: 'github', label: 'GitHub', Icon: GitHubIcon, available: true, add: 'link' },
  {
    id: 'webhooks',
    get label() {
      return translate('bots.webhooks.name', 'Webhooks')
    },
    Icon: Webhook,
    available: true,
    add: 'chat'
  }
]

/** The connectors that link an account, for lists of linked accounts across bots. */
export const ACCOUNT_CONNECTORS = BOT_CONNECTORS.filter((connector) => connector.add === 'link')

/** Whether an account connector can be added now on the host: GitHub also waits for its cloud. */
export function useBotConnectorAvailable(
  hostId: ExecutionHostId = LOCAL_EXECUTION_HOST_ID
): (connector: BotConnector) => boolean {
  const github = useBotGitHub(hostId)
  return (connector) =>
    connector.available && connector.id === 'github' && cloudHasIt(github.status)
}

/** The same test the bot's Connectors settings use, for connectors a bot's own record shows. */
export function connectorAdded(bot: Bot, id: BotConnector['id']): boolean {
  return id === 'github' && bot.github !== null
}

/**
 * One bot's connectors: which can be added and which it has. Webhooks count once the bot's host
 * answers with its hooks; until then, or with webhooks off, they're not offered.
 */
export function useBotConnectorState(bot: Bot): {
  /** The registry, less webhooks while they aren't offered. */
  catalog: readonly BotConnector[]
  available: (connector: BotConnector) => boolean
  added: (connector: BotConnector) => boolean
} {
  const accountAvailable = useBotConnectorAvailable(bot.hostId)
  const webhooks = useWebhooksConnector(bot)
  // GitHub sets up on the bot's host; an older one can't from here.
  const setUpHere = useBotHostHas(bot.hostId, BOTS_CONNECTORS_RUNTIME_CAPABILITY)
  return {
    catalog: BOT_CONNECTORS.filter((connector) => connector.id !== 'webhooks' || webhooks !== null),
    available: (connector) =>
      connector.id === 'webhooks' ? webhooks !== null : accountAvailable(connector) && setUpHere,
    added: (connector) =>
      connector.id === 'webhooks' ? webhooks === 'added' : connectorAdded(bot, connector.id)
  }
}

function cloudHasIt(status: 'loading' | 'off' | 'ready' | 'failed'): boolean {
  return status === 'ready' || status === 'failed'
}

/** The action that adds access to connected GitHub, on its chat card and its row: its install page
 *  adds repositories or organizations. */
export function connectorAddAccessLabel(): string {
  return translate('bots.connectors.addGitHubAccess', 'Add repositories or organizations')
}
