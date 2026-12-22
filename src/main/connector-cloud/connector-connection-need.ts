// Whether this host holds the connector connection: only a host the cloud can bring work to does.
import type { Bot } from '../../shared/bot-types'
import type { ConnectorTrigger } from '../../shared/connectors/connector-cloud-contract'

export function hostNeedsConnector(
  bots: readonly Pick<Bot, 'github'>[],
  triggers: readonly Pick<ConnectorTrigger, 'source'>[]
): boolean {
  return (
    bots.some((bot) => Boolean(bot.github)) ||
    triggers.some((trigger) => trigger.source === 'webhook' || trigger.source === 'github')
  )
}
