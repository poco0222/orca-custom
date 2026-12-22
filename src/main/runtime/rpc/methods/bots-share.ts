import {
  BotShareStatusParams,
  BotShareStop
} from '../../../../shared/rpc-contract/bots-share-params'
import { listBotLinks, stopBotLink } from '../../../bots/sharing/bot-share-client'
import { defineMethod, InvalidArgumentError, type RpcContext } from '../core'

function assertLocalOwner(context: RpcContext): void {
  if (
    context.caller?.kind !== 'desktop' ||
    context.plugin ||
    context.pairedDeviceId !== undefined ||
    context.clientKind === 'mobile' ||
    (context.callerScope && context.callerScope.kind !== 'owner')
  ) {
    throw new InvalidArgumentError('Manage existing bot links from the owner’s local Orca window.')
  }
}

export const BOT_SHARE_METHODS = [
  defineMethod({
    name: 'bots.share.status',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: BotShareStatusParams,
    handler: async (_params, context) => {
      assertLocalOwner(context)
      return listBotLinks()
    }
  }),
  defineMethod({
    name: 'bots.share.stop',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: BotShareStop,
    handler: async ({ shareId }, context) => {
      assertLocalOwner(context)
      return stopBotLink(shareId)
    }
  })
]
