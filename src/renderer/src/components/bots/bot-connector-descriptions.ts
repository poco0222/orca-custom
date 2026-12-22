import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { openBotConnectorsTab } from './bot-settings-open'
import type { BotConnector } from './bot-connectors'
import type { Bot } from '../../../../shared/bot-types'

export type BotConnectorId = BotConnector['id']

/** What a connector does for a bot, as Add connector and the chat's Connect card word it. */
export function connectorDescription(id: BotConnectorId): string {
  switch (id) {
    case 'webhooks':
      return translate(
        'bots.connectors.webhooks',
        'Let any tool or script start the bot with a web request. Set up in chat.'
      )
    case 'github':
      return translate(
        'bots.connectors.github',
        'Hand the bot work by @mentioning it, and start automations on GitHub events.'
      )
  }
}

/** The bot page's Connectors tab; from inside Settings, which lists them too, the dialog only closes. */
export function manageConnectors(bot: Bot, entryKey?: string): void {
  if (useAppStore.getState().activeView !== 'settings') {
    openBotConnectorsTab(bot, entryKey)
  }
}
