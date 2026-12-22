import { expect, it, vi } from 'vitest'
import { makeTestBot } from '../../../bots/bot.test-fixture'
import type { Bot } from '../../../../shared/bot-types'
import type { BotUpdateParams } from '../../../../shared/rpc-contract/bots-params'
import type { RpcContext } from '../core'
import { updateBot } from './bots-update'

vi.mock(import('../../../bots/bot-own-skills'), async (original) => ({
  ...(await original()),
  linkBotOwnSkills: async () => undefined
}))
vi.mock(import('../../../bots/bot-home'), async (original) => ({
  ...(await original()),
  botHomeFolder: () => '/fixture'
}))

function rig(agent: Bot['agent'] = 'claude') {
  const legacy = { id: 'old', name: 'Legacy' }
  const bot = makeTestBot({ agent, members: [legacy] })
  const update = vi.fn(async (_id: string, edit: (current: Bot) => BotUpdateParams['updates']) => ({
    ...bot,
    ...edit(bot)
  }))
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: these updates read only the bot store.
  const ctx = {
    runtime: { bots: { update }, getOrchestrationDb: () => ({ listUnreadBotRequests: () => [] }) }
  } as unknown as RpcContext
  return {
    legacy,
    update,
    run: (updates: BotUpdateParams['updates']) => updateBot({ botId: bot.id, updates }, ctx)
  }
}

it('rejects retired agents before storage while allowing an old bot to pause or change agent', async () => {
  const { run, update } = rig('pi')
  await expect(run({ agent: 'opencode' })).rejects.toThrow('supported agent')
  expect(update).not.toHaveBeenCalled()
  await expect(run({ launch: { model: 'vendor/model' } })).rejects.toThrow('supported agent')
  await expect(run({ paused: false })).rejects.toThrow('supported agent')
  expect((await run({ paused: true })).bot).toMatchObject({ paused: true, agent: 'pi' })
  expect((await run({ agent: 'dsh' })).bot.agent).toBe('dsh')
})

it.each([
  { slack: null },
  { slackApps: [] },
  { linear: null },
  { linearWorkspaces: [] },
  { discordServers: [] },
  { larkApps: [] },
  { telegramBots: [] },
  { telegramMirror: true },
  { slackMirror: true },
  { addMembers: [{ id: '1', name: 'Unknown' }] },
  { removeMember: { source: 'slack', id: 'old' } }
])('refuses retired writes before storage (%j)', async (updates) => {
  const { update, run } = rig()
  await expect(run(updates)).rejects.toThrow('Only GitHub')
  expect(update).not.toHaveBeenCalled()
})

it('keeps historical members unchanged when a GitHub member list is replaced', async () => {
  const { run, legacy } = rig()
  const github = { source: 'github', id: '1', name: 'New' }
  const { bot } = await run({ github: {}, members: [{ ...legacy, name: 'changed' }, github] })
  expect(bot.members).toEqual([legacy, github])
  expect(bot.github).toEqual({})
})
