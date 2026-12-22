import type { HandlerGroup } from '../dispatch/handler-group-manifest'

export const BOT_HANDLER_GROUPS: HandlerGroup[] = [
  {
    name: 'bot',
    keys: [
      'bot list',
      'bot chats',
      'bot asks',
      'bot chats open',
      'bot new-chat',
      'bot memory forget'
    ],
    load: async () => (await import('./bot.js')).BOT_HANDLERS
  },
  {
    name: 'bot-create',
    keys: ['bot create'],
    load: async () => (await import('./bot-create.js')).BOT_CREATE_HANDLERS
  },
  {
    name: 'bot-set',
    keys: ['bot set'],
    load: async () => (await import('./bot-set.js')).BOT_SET_HANDLERS
  },
  {
    name: 'bot-look-around',
    keys: ['bot suggest', 'bot look-around set'],
    load: async () => (await import('./bot-look-around.js')).BOT_LOOK_AROUND_HANDLERS
  },
  {
    name: 'bot-work',
    keys: ['bot work list', 'bot work forget'],
    load: async () => (await import('./bot-work.js')).BOT_WORK_HANDLERS
  },
  {
    name: 'bot-items',
    keys: [
      'bot item add',
      'bot item set',
      'bot item comment',
      'bot item done',
      'bot item cancel',
      'bot item link',
      'bot item reassign',
      'bot item list',
      'bot item show'
    ],
    load: async () => (await import('./bot-items.js')).BOT_ITEM_HANDLERS
  },
  {
    name: 'bot-import',
    keys: ['bot import sources', 'bot import read', 'bot import plan', 'bot import done'],
    load: async () => (await import('./bot-import.js')).BOT_IMPORT_HANDLERS
  },
  {
    name: 'bot-tools',
    keys: ['bot tools', 'bot tools add', 'bot tools rm', 'bot tools connect'],
    load: async () => (await import('./bot-tools.js')).BOT_TOOLS_HANDLERS
  },
  {
    name: 'webhooks',
    keys: ['webhooks list', 'webhooks show', 'webhooks calls', 'webhooks check'],
    load: async () => (await import('../webhooks/webhooks.js')).WEBHOOK_HANDLERS
  },
  {
    name: 'bot-reply',
    keys: ['bot reply'],
    load: async () => (await import('./bot-reply.js')).BOT_REPLY_HANDLERS
  },
  {
    name: 'bot-connectors',
    keys: ['bot connectors'],
    load: async () => (await import('./bot-connectors.js')).BOT_CONNECTORS_HANDLERS
  }
]
