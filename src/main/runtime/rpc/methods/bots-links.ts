import { BotLinkedAccount } from '../../../../shared/rpc-contract/bots-connector-setup-params'
import { defineMethod } from '../core'
import { withHostCloudClient } from './bots-connect'

export const BOT_LINKS_LIST = defineMethod({
  name: 'bots.links.list',
  permission: 'accounts-admin',
  share: 'not-shared',
  params: null,
  handler: async (_params, context) => {
    return withHostCloudClient(context, (client) => client.links.list())
  }
})

export const BOT_LINKS_UNLINK = defineMethod({
  name: 'bots.links.unlink',
  permission: 'accounts-admin',
  share: 'not-shared',
  params: BotLinkedAccount,
  handler: async (link, context) => {
    return withHostCloudClient(context, (client) => client.links.unlink(link))
  }
})

export const BOT_LINKS_METHODS = [BOT_LINKS_LIST, BOT_LINKS_UNLINK]
