import { readBotGitHub } from '@/lib/bot-github-state'
import { addGitHubAccess, openGitHubInstall } from '@/lib/bot-github-install-record'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import type { BotConnectorId } from './bot-connector-descriptions'
import { openGitHubInstallPage } from './github/github-install-page'
import type { Bot } from '../../../../shared/bot-types'

/** Opens an account connector's own setup, as Add connector does. `workspace`: the org asked for,
 *  e.g. by a chat card. */
export function startConnectorSetup(
  bot: Bot,
  connector: BotConnectorId,
  options: { workspace?: string } = {}
): void {
  if (connector !== 'github') {
    return
  }
  const github = readBotGitHub(bot.hostId)
  // Another org: a GitHub sign-in reads what the login picked reaches, and GitHub's install page
  // opens only for an org it can't. A paired web client can't start a sign-in: the page alone.
  if (bot.github && github.status === 'ready') {
    const installPage = () => void openGitHubInstallPage(bot, github.github.installUrl)
    if (isPairedWebClientWindow()) {
      installPage()
    } else {
      addGitHubAccess(bot, options.workspace, installPage)
    }
    return
  }
  // Its own always-mounted dialog: minimized to the pill, it outlives this bot's page.
  openGitHubInstall(bot)
}
