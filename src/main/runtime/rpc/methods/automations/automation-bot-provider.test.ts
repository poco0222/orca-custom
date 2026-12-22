import { expect, it, vi } from 'vitest'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import type { RuntimeStore } from '../../../construction/runtime-store-contract'
import { RuntimeAutomationController } from '../../../integrations/automations/runtime-automation-controller'
import { RpcDispatcher } from '../../dispatcher'
import { AUTOMATION_METHODS } from './automations'
import { makeTestBot } from '../../../../bots/bot.test-fixture'

const target = { botId: 'bot-1', runsIn: 'new', resultsTo: 'chat' } as const
const pinned = { ...target, agentSetup: { agent: 'claude' } } as const
const retired = { ...target, agentSetup: { agent: 'cursor' } } as const
const input = {
  name: 'Daily',
  prompt: 'Check',
  agentId: 'pi',
  bot: target,
  rrule: 'FREQ=DAILY',
  dtstart: 1
} as const
const old = { ...input, id: 'old', enabled: false }
const saved = { ...old, id: 'saved', bot: pinned, agentId: 'claude' }
const blocked = 'Unsupported automation provider'

function fixture() {
  const bot = makeTestBot({ agent: 'pi' })
  const fields = {
    getSettings: () => ({}),
    getBots: () => [{ ...bot }],
    listAutomations: () => [
      old,
      saved,
      { ...old, id: 'retired-pin', bot: retired, agentId: 'cursor' },
      { ...old, id: 'drifted', agentId: 'claude' }
    ],
    createAutomation: vi.fn((data: object) => ({ ...data, id: 'new' })),
    updateAutomation: vi.fn((_id: string, data: object) => ({ ...old, ...data })),
    updateAutomations: vi.fn((rows: { id: string; updates: object }[]) =>
      rows.map(({ id, updates }) => ({ id, automation: { ...old, ...updates } }))
    ),
    deleteAutomation: vi.fn()
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the controller only uses these scheduling and bot lookups.
  const store = fields as unknown as RuntimeStore
  const controller = new RuntimeAutomationController(store, {
    showManagedWorktree: vi.fn(),
    showRepo: vi.fn()
  })
  return { controller, bot, ...fields }
}

it('validates both the bot default and an explicit setup on create, including a bot switch before the write', async () => {
  const { controller, createAutomation, bot } = fixture()
  await expect(controller.create(input)).rejects.toThrow(blocked)
  await expect(controller.create({ ...input, bot: retired, agentId: 'cursor' })).rejects.toThrow(
    blocked
  )
  bot.agent = 'claude'
  await expect(
    controller.create({ ...input, agentId: 'claude' }, undefined, () => {
      bot.agent = 'pi'
    })
  ).rejects.toThrow(blocked)
  expect(createAutomation).not.toHaveBeenCalled()
  await expect(
    controller.create({ ...input, bot: pinned, agentId: 'claude' })
  ).resolves.toMatchObject({ agentId: 'claude' })
  bot.agent = 'gemini'
  await expect(controller.create({ ...input, agentId: 'gemini' })).resolves.toMatchObject({
    agentId: 'gemini'
  })
})

it('allows maintenance and switching, but never clears to a retired default or re-enables it', async () => {
  const { controller, updateAutomation, deleteAutomation, bot } = fixture()
  expect(controller.show('old')).toEqual(old)
  await expect(controller.update('saved', { bot: target })).rejects.toThrow(blocked)
  await expect(controller.update('saved', { bot: retired })).rejects.toThrow(blocked)
  await expect(controller.update('old', { enabled: true })).rejects.toThrow(blocked)
  expect(updateAutomation).not.toHaveBeenCalled()
  await controller.update('old', { name: 'Renamed', enabled: false })
  expect(updateAutomation.mock.calls[0][1]).not.toHaveProperty('agentId')
  await expect(controller.update('old', { bot: pinned, enabled: true })).resolves.toMatchObject({
    agentId: 'claude',
    enabled: true
  })
  bot.agent = 'codex'
  await expect(controller.update('saved', { bot: target })).resolves.toMatchObject({
    agentId: 'codex'
  })
  await controller.delete('old')
  expect(deleteAutomation).toHaveBeenCalledWith('old', undefined)
})

it('checks batch activation and sync against the live bot and preserves row order', async () => {
  const { controller, updateAutomations } = fixture()
  const rows = await controller.updateMany([
    { id: 'old', updates: { enabled: true } },
    { id: 'old', updates: { enabled: false, agentId: 'pi' } },
    { id: 'saved', updates: { enabled: true } }
  ])
  expect(rows).toMatchObject([
    { id: 'old', error: new Error(`${blocked}: pi`) },
    { id: 'old', automation: { enabled: false } },
    { id: 'saved', automation: { enabled: true } }
  ])
  expect(updateAutomations).toHaveBeenCalledWith([
    { id: 'old', updates: { enabled: false, workspaceId: 'folder:w1' } },
    { id: 'saved', updates: { enabled: true } }
  ])
})

it('rejects retired nested RPC selections before handing them to the runtime', async () => {
  const fields = {
    getRuntimeId: () => 'host',
    bots: { list: () => [makeTestBot({ agent: 'pi' })] },
    createAutomation: vi.fn(async () => saved),
    updateAutomation: vi.fn(async () => saved),
    showAutomation: (id: string) => (id === 'old' ? old : saved)
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the dispatcher only needs these bot and automation methods.
  const runtime = fields as unknown as OrcaRuntimeService
  const dispatcher = new RpcDispatcher({ runtime, methods: AUTOMATION_METHODS })
  const send = (method: string, params: Record<string, unknown>) =>
    dispatcher.dispatch({ id: 'request', authToken: 'test', method, params })
  const refused = {
    ok: false,
    error: { code: 'invalid_argument', message: expect.stringContaining(blocked) }
  }
  expect(
    await send('automation.create', { ...input, agentId: 'codex', bot: retired })
  ).toMatchObject(refused)
  expect(await send('automation.create', { ...input, agentId: 'codex' })).toMatchObject(refused)
  expect(await send('automation.update', { id: 'old', updates: { enabled: true } })).toMatchObject(
    refused
  )
  for (const bot of [target, retired]) {
    expect(await send('automation.update', { id: 'saved', updates: { bot } })).toMatchObject(
      refused
    )
  }
  expect(fields.createAutomation).not.toHaveBeenCalled()
  expect(fields.updateAutomation).not.toHaveBeenCalled()
  expect(
    await send('automation.update', { id: 'old', updates: { bot: pinned, enabled: true } })
  ).toMatchObject({ ok: true })
})

it('keeps a historical override readable but cannot renew or replace it with a retired selection', async () => {
  const { controller, bot, updateAutomation } = fixture()
  bot.agent = 'codex'
  await controller.update('retired-pin', { name: 'Rename', bot: retired })
  expect(updateAutomation.mock.calls[0][1]).not.toHaveProperty('agentId')
  await expect(controller.update('retired-pin', { enabled: true })).rejects.toThrow(blocked)
  await expect(
    controller.update('retired-pin', {
      bot: { ...retired, agentSetup: { agent: 'cursor', launch: { model: 'other' } } }
    })
  ).rejects.toThrow(blocked)
  await expect(
    controller.update('retired-pin', { bot: target, enabled: true })
  ).resolves.toMatchObject({ agentId: 'codex' })
})

it('does not sync a newly retired bot agent into a schedule, even while clearing a chat and enabling it', async () => {
  const { controller, updateAutomations } = fixture()
  const rows = await controller.updateMany([
    { id: 'drifted', updates: { agentId: 'pi' } },
    { id: 'old', updates: { clearBotChat: true, enabled: true } }
  ])
  expect(rows).toMatchObject([
    { id: 'drifted', error: new Error(`${blocked}: pi`) },
    { id: 'old', error: new Error(`${blocked}: pi`) }
  ])
  expect(updateAutomations).not.toHaveBeenCalled()
})
