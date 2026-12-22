import { describe, expect, it } from 'vitest'
import {
  ConnectorDiscordState,
  discordGlobalDefaultBot,
  discordGuildDefaultBot
} from '../../../../shared/connector-bot-discord-contract'
import { botShareDiscordState } from '../../../bots/team-share/bot-share-connector-views'
const GUILD_ID = '100000000000000001'
const USER_A = '200000000000000001'
const USER_B = '200000000000000002'

describe('Discord cloud client, RPC methods, and scoped views', () => {
  it('drops malformed entries in Discord state and resolves per-user and fallback defaults', () => {
    const parsed = ConnectorDiscordState.parse({
      allowed: true,
      canInstall: true,
      accounts: [
        { userId: USER_A, username: 'mchen', displayName: 'Maya Chen', defaultBotId: 'bot-1' },
        { userId: 'not-a-snowflake', username: 'bad', displayName: 'Bad' }
      ],
      defaultBotId: 'bot-fallback',
      guilds: [
        {
          guildId: GUILD_ID,
          name: 'Northstar Labs',
          installed: true,
          joined: true,
          defaultBotId: 'bot-1',
          defaultBotByUserId: { [USER_A]: 'bot-1', [USER_B]: 'bot-2' },
          connectedAt: 1_700_000_000_000
        },
        { guildId: 'bad', name: 'Invalid' }
      ]
    })

    expect(parsed.accounts).toHaveLength(1)
    expect(parsed.guilds).toHaveLength(1)
    expect(discordGlobalDefaultBot(parsed, USER_A)).toBe('bot-1')
    expect(discordGlobalDefaultBot(parsed, USER_B)).toBe('bot-fallback')
    expect(
      discordGlobalDefaultBot(
        {
          ...parsed,
          accounts: [{ ...parsed.accounts[0], defaultBotId: null }]
        },
        USER_A
      )
    ).toBeNull()
    expect(discordGuildDefaultBot(parsed.guilds[0], USER_B)).toBe('bot-2')

    const scoped = botShareDiscordState(parsed, 'bot-1')
    expect(scoped.allowed).toBe(false)
    expect(scoped.canInstall).toBe(false)
    expect(scoped.defaultBotId).toBeNull()
    expect(scoped.accounts[0]?.defaultBotId).toBe('bot-1')
    expect(scoped.guilds[0]?.defaultBotByUserId).toEqual({ [USER_A]: 'bot-1', [USER_B]: null })
  })
})
