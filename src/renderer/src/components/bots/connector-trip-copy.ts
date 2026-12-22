// What a GitHub connect trip says when it ends: every surface that runs or finishes one reads it here.
import { translate } from '@/i18n/i18n'
import { botGitHubErrorMessage } from './github/bot-github-copy'

export function connectorTripErrorMessage(code: string, hostName: string | null): string {
  return botGitHubErrorMessage(code, hostName)
}

export function connectorConnectedMessage(): string {
  return translate('bots.github.connect.connected', 'GitHub connected.')
}
