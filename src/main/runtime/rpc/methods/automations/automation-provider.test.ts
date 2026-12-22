import { expect, it, vi } from 'vitest'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import type { RuntimeStore } from '../../../construction/runtime-store-contract'
import { RuntimeAutomationController } from '../../../integrations/automations/runtime-automation-controller'
import { RpcDispatcher } from '../../dispatcher'
import { AUTOMATION_METHODS } from './automations'

const input = {
  name: 'Daily',
  prompt: 'Check',
  agentId: 'pi',
  repo: 'repo',
  rrule: 'FREQ=DAILY',
  dtstart: 1
} as const
const legacy = { ...input, id: 'old', enabled: true }
const active = { ...legacy, id: 'active', agentId: 'codex' }

it('refuses retired automation providers at RPC admission but accepts reading, disabling and switching away', async () => {
  const createAutomation = vi.fn(async () => active)
  const updateAutomation = vi.fn(async () => active)
  const fields = {
    getRuntimeId: () => 'host',
    createAutomation,
    updateAutomation,
    showAutomation: () => legacy,
    automationOwnerPrecondition: () => null
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the dispatcher only uses these project automation methods.
  const runtime = fields as unknown as OrcaRuntimeService
  const dispatcher = new RpcDispatcher({ runtime, methods: AUTOMATION_METHODS })
  const send = (method: string, params: Record<string, unknown>) =>
    dispatcher.dispatch({ id: 'request', authToken: 'test', method, params })
  const refused = {
    ok: false,
    error: {
      code: 'invalid_argument',
      message: expect.stringContaining('Unsupported automation provider')
    }
  }
  expect(await send('automation.create', input)).toMatchObject(refused)
  expect(
    await send('automation.update', { id: 'old', updates: { agentId: 'goose' } })
  ).toMatchObject(refused)
  expect(createAutomation).not.toHaveBeenCalled()
  expect(updateAutomation).not.toHaveBeenCalled()
  expect(await send('automation.show', { id: 'old' })).toMatchObject({
    ok: true,
    result: { automation: { agentId: 'pi' } }
  })
  expect(await send('automation.create', { ...input, agentId: 'codex' })).toMatchObject({
    ok: true
  })
  for (const updates of [
    { enabled: false },
    { agentId: 'pi', enabled: false },
    { agentId: 'codex' }
  ]) {
    expect(await send('automation.update', { id: 'old', updates })).toMatchObject({ ok: true })
  }
  expect(updateAutomation).toHaveBeenCalledTimes(3)
})

function fixture() {
  const fields = {
    listAutomations: () => [legacy, active],
    createAutomation: vi.fn((data: object) => ({ ...data, id: 'new' })),
    updateAutomation: vi.fn((_id: string, data: object) => ({ ...legacy, ...data })),
    updateAutomations: vi.fn((rows: { id: string; updates: object }[]) =>
      rows.map(({ id, updates }) => ({ id, automation: { ...legacy, ...updates } }))
    ),
    deleteAutomation: vi.fn()
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only project automation persistence methods are exercised.
  const store = fields as unknown as RuntimeStore
  const controller = new RuntimeAutomationController(store, {
    showManagedWorktree: vi.fn(),
    showRepo: async () => ({
      id: 'repo',
      path: '/repo',
      displayName: 'repo',
      badgeColor: '#fff',
      addedAt: 1,
      connectionId: null
    })
  })
  return { controller, ...fields }
}

it('guards direct project writes without locking a legacy schedule', async () => {
  const { controller, createAutomation, updateAutomation, deleteAutomation } = fixture()
  await expect(controller.create(input)).rejects.toThrow('Unsupported automation provider: pi')
  await expect(controller.update('active', { agentId: 'pi' })).rejects.toThrow(
    'Unsupported automation provider: pi'
  )
  expect(createAutomation).not.toHaveBeenCalled()
  expect(updateAutomation).not.toHaveBeenCalled()
  await expect(controller.create({ ...input, agentId: 'gemini' })).resolves.toMatchObject({
    agentId: 'gemini'
  })
  expect(controller.show('old')).toEqual(legacy)
  await expect(controller.update('old', { enabled: false, agentId: 'pi' })).resolves.toMatchObject({
    enabled: false,
    agentId: 'pi'
  })
  expect(updateAutomation.mock.calls[0][1]).toEqual({ enabled: false })
  await expect(controller.update('old', { agentId: 'codex' })).resolves.toMatchObject({
    agentId: 'codex'
  })
  await controller.delete('old')
  expect(deleteAutomation).toHaveBeenCalledWith('old', undefined)
})

it('isolates a rejected batch row and preserves valid changes in order', async () => {
  const { controller, updateAutomations } = fixture()
  const rows = await controller.updateMany([
    { id: 'active', updates: { agentId: 'pi' } },
    { id: 'old', updates: { enabled: false, agentId: 'pi' } },
    { id: 'active', updates: { agentId: 'dsh' } }
  ])
  expect(rows).toMatchObject([
    { id: 'active', error: new Error('Unsupported automation provider: pi') },
    { id: 'old', automation: { enabled: false } },
    { id: 'active', automation: { agentId: 'dsh' } }
  ])
  expect(updateAutomations).toHaveBeenCalledWith([
    { id: 'old', updates: { enabled: false } },
    { id: 'active', updates: { agentId: 'dsh' } }
  ])
})
