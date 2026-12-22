// The desktop's reads of a bot's connectors, as the shared list (src/shared/bots/bot-connector-entries). Settings
// and the bot page's Connectors tab list these rows; Needs you and the tab count the ones that need the owner.
import { useMemo } from 'react'
import { ownBotHost } from '@/lib/bot-hosts'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useBotGitHub, type BotGitHubView } from '@/lib/bot-github-state'
import type { Bot } from '../../../../shared/bot-types'
import {
  botConnectorEntries as sharedBotConnectorEntries,
  type BotConnectorEntry as SharedBotConnectorEntry
} from '../../../../shared/bots/bot-connector-entries'
import { useBotTools, type BotToolsCheck, type BotToolsView } from './bot-tool-checks'
import { gitHubCardFace } from './github/bot-github-card-face'
import { botConnectorTitleSeparator } from './bot-connector-titles'
import { translate } from '@/i18n/i18n'

/** A bot may still have links from services this build no longer connects; those get no row. */
export type BotConnectorEntry = Extract<
  SharedBotConnectorEntry,
  { kind: 'github' | 'webhooks' | 'app' }
>

/** What the list is built from: the stores each connector's row reads. */
export type BotConnectorSources = {
  github: BotGitHubView
  tools: BotToolsView
}

type BotConnectorInventory = {
  entries: BotConnectorEntry[]
  /** Absent rows from these services may still be configured on the host. */
  unresolved: string[]
}

const EMPTY_INVENTORY: BotConnectorInventory = { entries: [], unresolved: [] }

/**
 * The bot's connector rows in list order; null (no bot shown) reads nothing. Only a shown list
 * checks its apps' sign-ins (`apps`); counts and badges take a check it already ran (`finished`).
 */
export function useBotConnectorEntries(
  bot: Bot | null,
  appsCheck: Extract<BotToolsCheck, 'apps' | 'finished'> = 'finished'
): BotConnectorEntry[] {
  return useBotConnectorInventory(bot, appsCheck).entries
}

export function useBotConnectorInventory(
  bot: Bot | null,
  appsCheck: Extract<BotToolsCheck, 'apps' | 'finished'>
): BotConnectorInventory {
  const shown = bot !== null
  const hostId = bot?.hostId ?? ownBotHost().hostId
  const github = useBotGitHub(hostId, shown)
  const { view: tools } = useBotTools(bot, appsCheck)
  // Changes with the UI language, so the translated titles follow a switch.
  const t = useTranslate()
  // The panel header, tab and toggle all read it, so one list per change of its sources.
  return useMemo(() => {
    if (!bot) {
      return EMPTY_INVENTORY
    }
    const unresolved: string[] = []
    if (bot.github && github.status !== 'ready') {
      unresolved.push('github')
    }
    if (tools.status !== 'ready') {
      unresolved.push('app')
    }
    return { entries: botConnectorEntries(bot, { github, tools }, t), unresolved }
  }, [bot, github, tools, t])
}

/** The list itself, from the bot and its sources. */
export function botConnectorEntries(
  bot: Bot,
  { github, tools }: BotConnectorSources,
  t: Translate = translate
): BotConnectorEntry[] {
  return sharedBotConnectorEntries(bot, {
    slack: () => ({ workspace: null, needsOwner: false, updateNeeded: false }),
    linearNeedsOwner: () => false,
    github: {
      installations:
        github.status === 'ready' && github.github.account ? github.github.installations : [],
      needsOwner: gitHubCardFace(github, null).status?.tone === 'attention'
    },
    google: null,
    composio: { key: undefined, added: false, unread: false, connections: [] },
    tools:
      tools.status === 'ready' && 'own' in tools.tools
        ? { own: tools.tools.own, problems: tools.problems }
        : null,
    words: {
      webhooks: t('bots.webhooks.name', 'Webhooks'),
      viaComposio: '',
      composioApps: '',
      titleSeparator: botConnectorTitleSeparator()
    }
  }).filter(
    (entry): entry is BotConnectorEntry =>
      entry.kind === 'github' || entry.kind === 'webhooks' || entry.kind === 'app'
  )
}
