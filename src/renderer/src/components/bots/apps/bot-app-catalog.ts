// What "Add to <bot>" lists: each app once, under the route that reaches it directly (Orca's own
// connector or an official MCP server), in its natural category. A new MCP app is one BOT_MCP_APPS entry and its logo in BotAppBrandLogo.
import { translate } from '@/i18n/i18n'
import type { BotConnector } from '../bot-connectors'
import {
  BOT_APP_CATEGORIES,
  BOT_MCP_APPS,
  type BotAppCategory,
  type BotMcpApp
} from '../../../../../shared/bots/bot-mcp-apps'
import { botMcpAppLine } from '../../../../../shared/bots/bot-app-lines'

export type { BotAppCategory }
export { BOT_APP_CATEGORIES }

export function botAppCategoryName(category: BotAppCategory): string {
  switch (category) {
    case 'coding':
      return translate('bots.apps.category.coding', 'Coding')
    case 'chat':
      return translate('bots.apps.category.chat', 'Chat')
    case 'monitoring':
      return translate('bots.apps.category.monitoring', 'Monitoring')
    case 'docs':
      return translate('bots.apps.category.docs', 'Docs and projects')
    case 'mail':
      return translate('bots.apps.category.mail', 'Mail and meetings')
    case 'sales':
      return translate('bots.apps.category.sales', 'Sales and support')
    case 'design':
      return translate('bots.apps.category.design', 'Design')
  }
}

/** An app the bot reaches directly. */
export type BotDirectApp = { category: BotAppCategory } & (
  | {
      /** One of Orca's own connectors, set up by its own dialogs. */
      route: 'connector'
      connector: Exclude<BotConnector['id'], 'webhooks'>
    }
  | {
      /** An MCP server: added to the bot's tools by URL under `id`, then signed in to in a browser. */
      route: 'mcp'
      id: string
      name: string
      line: string
      url: string
      variable?: BotMcpApp['variable']
      signIn: BotMcpApp['signIn']
    }
)

export const DIRECT_APPS: readonly BotDirectApp[] = [
  { route: 'connector', connector: 'github', category: 'coding' },
  ...BOT_MCP_APPS.map(({ id, name, line, url, variable, signIn, category }): BotDirectApp => ({
    route: 'mcp',
    id,
    name,
    line,
    url,
    variable,
    signIn,
    category
  }))
]

/** A row's one line: what the app does for the bot, before it is added. */
export function directAppLine(app: BotDirectApp): string {
  if (app.route === 'mcp') {
    return botMcpAppLine(app, translate)
  }
  return translate('bots.apps.line.github', 'Mentions and events on issues and PRs')
}

export function matchesAppQuery(query: string, ...texts: string[]): boolean {
  const needle = query.trim().toLocaleLowerCase()
  return !needle || texts.some((text) => text.toLocaleLowerCase().includes(needle))
}
