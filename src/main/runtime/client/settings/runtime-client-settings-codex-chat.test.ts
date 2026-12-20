import { createAgentModelCatalogService } from '../../../native-chat/agent-model-catalog/agent-model-catalog-service'
import {
  AgentModelCatalogStore,
  type AgentModelCatalogSuccess
} from '../../../native-chat/agent-model-catalog/agent-model-catalog-store'
import { expect, it, vi, onTestFinished, beforeEach } from 'vitest'
import { getDefaultSettings } from '../../../../shared/orca-profiles/constants'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { agentSessionRecordFixture } from '../../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { structuredLaunchSeedOptions } from '../../../../shared/native-chat/input/session-options/native-chat-session-option-defaults'
import {
  codexChatAccountKey,
  codexChatSeed
} from '../../agent-session/environment/structured-agent-account-home'
import { RuntimeClientSettingsController } from './runtime-client-settings'

vi.mock('../../../native-chat/agent-session-wire/host/structured-agent-session-registry', () => ({
  getStructuredAgentSessionHost: () => ({
    childAccountHome: () => live,
    deps: {
      launchAccountHome: () => launch(),
      modelCatalog,
      store: {
        listConversations: () => [record],
        getRecord: (id: string) => (id === record.sessionId ? record : null)
      }
    }
  })
}))

let modelCatalog: ReturnType<typeof createAgentModelCatalogService> | undefined
const home = (id: string) => ({ variable: 'CODEX_HOME', path: `/synthetic/${id}` })
const account = (id: string) => ({
  id,
  managedHomePath: home(id).path,
  email: '',
  createdAt: 1,
  updatedAt: 1,
  lastAuthenticatedAt: 1
})
const original = {
  ...agentSessionRecordFixture(),
  provider: 'codex',
  options: { model: 'actual' },
  accountHome: home('a'),
  launchedAccount: { accountHome: home('a'), fence: 7 }
}

let live: ReturnType<typeof home> | undefined
let launch: () => Promise<ReturnType<typeof home> | null>
let record: ReturnType<typeof agentSessionRecordFixture> = original

beforeEach(() => {
  live = undefined
  launch = async () => home('b')
  record = original
})

function picker() {
  const settings = getDefaultSettings('/synthetic')
  settings.codexManagedAccounts = [account('a'), account('b')]
  settings.activeCodexManagedAccountId = 'b'
  settings.nativeChatSessionOptions = {
    codex: { interactiveByAccount: { 'acct:b': { model: 'other' } } }
  }
  const store = {
    getSettings: () => settings,
    updateSettings: (changes: Partial<GlobalSettings>) => Object.assign(settings, changes),
    runDurableMutation: vi.fn()
  }
  const controller = new RuntimeClientSettingsController(store)
  const effort = (adopt: boolean, value = 'high') =>
    controller.updateNativeChatSessionOptions(
      {
        type: 'apply-picks',
        sessionId: record.sessionId,
        agent: 'codex',
        picks: [{ optionId: 'effort', modelId: 'stale', value, adoptModelAsLaunchDefault: adopt }]
      },
      null
    )
  return { settings, effort, store }
}

it('keeps a live effort pick on the running account and actual model after selection changes', async () => {
  live = home('a')
  const { settings, effort, store } = picker()
  const seed = () => codexChatSeed(store, record.location, home('a'))
  await effort(false)
  expect((await seed())?.model).toBeUndefined()
  await Promise.all([effort(true, 'low'), effort(true)])
  expect(await seed()).toMatchObject({ model: 'actual', effort: 'high' })
  expect(structuredLaunchSeedOptions(settings, 'codex', 'chat')?.model).toBe('other')
  expect(structuredLaunchSeedOptions(settings, 'codex', 'chat', null)?.model).toBeUndefined()
  settings.activeRuntimeEnvironmentId = 'remote'
  expect(structuredLaunchSeedOptions(settings, 'codex', 'chat')?.model).toBe('other')
  settings.agentLaunchChoices = { codex: { model: 'fixed' } }
  expect((await seed())?.model).toBe('fixed')
  expect((await seed())?.effort).toBeUndefined()
  expect(JSON.stringify(settings.nativeChatSessionOptions)).not.toContain('/synthetic/')
})

it.each(['blank', 'idle'])(
  'uses the next launch after switching from A to B in a %s chat',
  async (kind) => {
    if (kind === 'blank') {
      record = { ...original, launchedAccount: undefined, providerHandleChain: [] }
    }
    const { settings, effort } = picker()
    await effort(true)
    expect(
      settings.nativeChatSessionOptions?.codex?.interactiveByAccount?.['acct:a']
    ).toBeUndefined()
    expect(structuredLaunchSeedOptions(settings, 'codex', 'chat')).toMatchObject({
      model: 'actual',
      effort: 'high'
    })
  }
)

it('does not infer an account from history if the next launch is unknown or unreadable', async () => {
  const { settings, effort } = picker()
  const before = settings.nativeChatSessionOptions
  launch = async () => null
  await effort(true)
  launch = async () => {
    throw new Error('unreadable')
  }
  await effort(true)
  expect(settings.nativeChatSessionOptions).toBe(before)
})

it('captures a live pick before waiting for an earlier delayed lookup', async () => {
  const { settings, effort } = picker()
  const pending = Promise.withResolvers<ReturnType<typeof home>>()
  launch = () => pending.promise
  const first = effort(true, 'low')
  live = home('a')
  const second = effort(true, 'high')
  live = home('b')
  pending.resolve(home('b'))
  await Promise.all([first, second])
  expect(structuredLaunchSeedOptions(settings, 'codex', 'chat', 'acct:a')?.effort).toBe('high')
  expect(structuredLaunchSeedOptions(settings, 'codex', 'chat', 'acct:b')?.effort).toBe('low')
})

it('rejects unknown and ambiguous bindings and separates WSL distributions', async () => {
  const a = account('a')
  expect(await codexChatAccountKey(home('unknown'), record.location, [a])).toBeNull()
  expect(await codexChatAccountKey(home('a'), record.location, [a, { ...a, id: 'b' }])).toBeNull()
  const wsl = { ...a, managedHomeRuntime: 'wsl' as const, wslDistro: 'one' }
  expect(
    await codexChatAccountKey(home('a'), { ...record.location, wslDistro: 'two' }, [wsl])
  ).toBeNull()
  expect(
    await codexChatAccountKey(home('a'), { ...record.location, wslDistro: 'one' }, [wsl])
  ).toBe('acct:a')
})

it('filters only from a complete, fresh catalog for the same home, without refreshing it', async () => {
  let now = 1000
  const settings = getDefaultSettings('/synthetic')
  settings.codexManagedAccounts = [account('a'), account('b')]
  const choice = { model: 'actual', valuesByModel: { actual: { effort: 'high' } } }
  settings.nativeChatSessionOptions = {
    codex: { interactiveByAccount: { 'acct:a': choice, 'acct:b': choice } }
  }
  const seed = (id: string) =>
    codexChatSeed({ getSettings: () => settings }, record.location, home(id))
  let probes = 0
  const run = async (): Promise<AgentModelCatalogSuccess> => {
    probes++
    return {
      origin: 'probe',
      complete: true,
      models: [
        {
          id: 'actual',
          label: 'Actual',
          isDefault: true,
          efforts: [{ value: 'low', label: 'Low' }]
        }
      ]
    }
  }
  modelCatalog = createAgentModelCatalogService({
    store: new AgentModelCatalogStore({ now: () => now }),
    getConversation: () => undefined,
    getRecord: () => undefined,
    drivesRecord: () => true,
    resolveAccountHome: async () => home('a'),
    workspaceMayOverrideDefaultModel: async () => false,
    probes: {
      codex: Object.assign(run, { resolve: async () => ({ identity: { command: 'codex' }, run }) })
    }
  })
  onTestFinished(async () => {
    await modelCatalog?.stop()
    modelCatalog = undefined
  })
  expect((await seed('a'))?.effort).toBe('high')
  await modelCatalog.read({ agent: 'codex', waitForListing: true })
  expect((await seed('a'))?.effort).toBeUndefined()
  expect((await seed('b'))?.effort).toBe('high')
  choice.model = 'retired'
  expect((await seed('a'))?.model).toBeUndefined()
  now += 60 * 60 * 1000
  expect((await seed('a'))?.model).toBe('retired')
  expect(probes).toBe(1)
})
