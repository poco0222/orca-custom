// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cleanupCreateMessageFixture,
  created,
  createParams,
  mocks,
  resetCreateMessageFixture,
  target
} from './structured-agent-session-launch-create-message.test-fixture'
import { startStructuredAgentLaunch } from './structured-agent-session-launch'
import {
  getStructuredAgentSessionLaunchSelection,
  holdStructuredAgentSessionLaunchOption
} from './structured-agent-session-launch-options'
import { recordHostModelCatalogSnapshot } from '../../../runtime/native-chat/model-catalogs/host-model-catalog-snapshots'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'

const levels = (values: string[]) => values.map((value) => ({ value, label: value }))

let restore: (() => void) | undefined
beforeEach(() => {
  restore = resetCreateMessageFixture()
})
afterEach(() => {
  delete mocks.settings.nativeChatSessionOptions
  delete mocks.settings.agentLaunchChoices
  delete mocks.settings.activeCodexManagedAccountId
  delete mocks.settings.activeCodexManagedAccountIdsByRuntime
  cleanupCreateMessageFixture(restore)
})

// The seed names a model the host may no longer run; only a chosen model pins the opening turn.
const staleCodexSeed = { codex: { model: 'gpt-6-luna', options: { effort: 'low' } } }
const codexCases: {
  name: string
  launchOptions?: Record<string, string>
  held?: Record<string, string>
  pins?: true
}[] = [
  { name: 'untouched' },
  { name: 'permission only', launchOptions: { permissionMode: 'full-access' } },
  { name: 'plan only', launchOptions: { interactionMode: 'plan' } },
  { name: 'effort only', launchOptions: { effort: 'high' } },
  { name: 'held effort only', held: { effort: 'high' } },
  { name: 'explicit model', launchOptions: { model: 'gpt-6.3-astra' }, pins: true },
  { name: 'held model', held: { model: 'gpt-6.3-astra' }, pins: true }
]

function startCodex(launchOptions?: Record<string, string>, agent: 'codex' | 'claude' = 'codex') {
  mocks.call.mockImplementation(async () => created())
  return startStructuredAgentLaunch('workspace-1', agent, {
    requestId: createNonSecureContextUuid(),
    executionHostId: 'local',
    prompt: 'opening text',
    launchOptions
  })
}

it.each(codexCases)(
  'only pins a chosen Codex model on the opening prompt ($name)',
  async (input) => {
    mocks.settings.agentLaunchChoices = staleCodexSeed
    mocks.exactSupport.mockResolvedValue(true)
    const launch = startCodex(input.launchOptions)
    for (const [id, value] of Object.entries(input.held ?? {})) {
      void holdStructuredAgentSessionLaunchOption(launch.sessionId, id, value)
    }
    await vi.waitFor(() => expect(mocks.call).toHaveBeenCalled())
    const { firstMessage, options, optionsMode } = createParams()
    expect(firstMessage?.body).toBeDefined()
    if (input.launchOptions) {
      expect(options).toMatchObject(input.launchOptions)
    }
    if (input.pins) {
      expect(firstMessage?.selection?.model).toBe('gpt-6.3-astra')
      expect(options?.model).toBe('gpt-6.3-astra')
      // Replacing the host's remembered pair keeps the old effort off the new model's later turns.
      expect(optionsMode).toBe('replace-model-selection')
      expect(options?.effort).toBeUndefined()
    } else {
      expect(options?.model).toBeUndefined()
      expect(firstMessage).not.toHaveProperty('selection')
      expect(optionsMode).toBeUndefined()
    }
  }
)

it('keeps a stale Codex seed model from becoming the default through an effort-only pick', async () => {
  mocks.settings.agentLaunchChoices = staleCodexSeed
  mocks.exactSupport.mockResolvedValue(true)
  const launch = startCodex()
  void holdStructuredAgentSessionLaunchOption(launch.sessionId, 'effort', 'high')
  await vi.waitFor(() =>
    expect(mocks.rpc).toHaveBeenCalledWith(
      target,
      'settings.mutateNativeChatSessionOptions',
      expect.objectContaining({ type: 'apply-picks', agent: 'codex' }),
      expect.anything()
    )
  )
  const picks = mocks.rpc.mock.calls.flatMap(([, method, mutation]) =>
    method === 'settings.mutateNativeChatSessionOptions' ? mutation.picks : []
  )
  expect(picks).toEqual([
    {
      modelId: 'gpt-6-luna',
      optionId: 'effort',
      value: 'high',
      adoptModelAsLaunchDefault: false
    }
  ])
})

it('still adopts a held Codex model pick as the remembered default', async () => {
  mocks.settings.agentLaunchChoices = staleCodexSeed
  mocks.exactSupport.mockResolvedValue(true)
  const launch = startCodex()
  void holdStructuredAgentSessionLaunchOption(launch.sessionId, 'model', 'gpt-6.3-astra')
  void holdStructuredAgentSessionLaunchOption(launch.sessionId, 'effort', 'high')
  await vi.waitFor(() => expect(mocks.rpc).toHaveBeenCalled())
  const picks = mocks.rpc.mock.calls.flatMap(([, method, mutation]) =>
    method === 'settings.mutateNativeChatSessionOptions' ? mutation.picks : []
  )
  expect(picks).toContainEqual({
    modelId: 'gpt-6.3-astra',
    optionId: 'model',
    value: 'gpt-6.3-astra'
  })
  expect(picks).toContainEqual({ modelId: 'gpt-6.3-astra', optionId: 'effort', value: 'high' })
})

it('leaves a held Codex model in overlay mode on a host without options-mode', async () => {
  mocks.settings.agentLaunchChoices = staleCodexSeed
  mocks.exactSupport.mockResolvedValue(true)
  mocks.supportsMode.mockResolvedValue(false)
  const launch = startCodex()
  void holdStructuredAgentSessionLaunchOption(launch.sessionId, 'model', 'gpt-6.3-astra')
  await vi.waitFor(() => expect(mocks.call).toHaveBeenCalled())
  const { firstMessage, options, optionsMode } = createParams()
  expect(optionsMode).toBeUndefined()
  expect(options?.model).toBe('gpt-6.3-astra')
  expect(firstMessage?.selection?.model).toBe('gpt-6.3-astra')
})

describe('a new local Codex chat seeds the pair remembered for the current account', () => {
  const remembered = (model: string, effort: string) => ({
    model,
    valuesByModel: { [model]: { effort } }
  })
  beforeEach(() => {
    mocks.settings.activeCodexManagedAccountId = 'work'
    mocks.settings.activeCodexManagedAccountIdsByRuntime = { host: 'work', wsl: {} }
    mocks.settings.nativeChatSessionOptions = {
      // Older releases' top-level record stays dormant.
      codex: {
        ...remembered('legacy-model', 'xhigh'),
        interactiveByAccount: {
          'acct:work': remembered('gpt-6.3-astra', 'medium'),
          'acct:personal': remembered('gpt-6-luna', 'low')
        }
      }
    }
    mocks.exactSupport.mockResolvedValue(true)
  })

  it('seeds the account pair without pinning it on the opening prompt', async () => {
    const launch = startCodex()
    expect(getStructuredAgentSessionLaunchSelection(launch.sessionId)?.seed).toMatchObject({
      model: 'gpt-6.3-astra',
      effort: 'medium'
    })
    await vi.waitFor(() => expect(mocks.call).toHaveBeenCalled())
    const { firstMessage, options } = createParams()
    expect(options?.model).toBeUndefined()
    expect(firstMessage).not.toHaveProperty('selection')
  })

  it('lets a fixed Settings model win over the remembered pair', () => {
    mocks.settings.agentLaunchChoices = { codex: { model: 'gpt-6-luna' } }
    const launch = startCodex()
    expect(getStructuredAgentSessionLaunchSelection(launch.sessionId)?.seed?.model).toBe(
      'gpt-6-luna'
    )
  })

  it('reads no remembered pair when the account is unknown', () => {
    delete mocks.settings.activeCodexManagedAccountIdsByRuntime
    delete mocks.settings.activeCodexManagedAccountId
    const launch = startCodex()
    expect(getStructuredAgentSessionLaunchSelection(launch.sessionId)?.seed?.model).toBeUndefined()
  })
})

it('keeps the seeded opening selection for agents other than Codex', async () => {
  mocks.settings.agentLaunchChoices = { claude: { model: 'claude-opus-4-6' } }
  mocks.exactSupport.mockResolvedValue(true)
  startCodex(undefined, 'claude')
  await vi.waitFor(() => expect(mocks.call).toHaveBeenCalled())
  const { firstMessage, optionsMode } = createParams()
  expect(firstMessage?.selection?.model).toBe('claude-opus-4-6')
  expect(optionsMode).toBeUndefined()
})

it('creates an Antigravity chat with the settings level carried to its model', async () => {
  // Settings: Carbon at Medium. Flash offers only Low and High.
  recordHostModelCatalogSnapshot(target, 'antigravity', null, {
    origin: 'probe',
    fetchedAt: 1,
    listingNamesConfiguredModel: true,
    defaultHoldsInEveryWorkspace: true,
    models: [
      {
        id: 'gemini-4-carbon',
        label: 'Carbon',
        isDefault: true,
        defaultEffort: 'medium',
        efforts: levels(['low', 'medium', 'high'])
      },
      { id: 'gemini-3.8-flash', label: 'Flash', isDefault: false, efforts: levels(['low', 'high']) }
    ]
  })
  mocks.call.mockImplementation(async () => created())
  startStructuredAgentLaunch('workspace-1', 'antigravity', {
    requestId: createNonSecureContextUuid(),
    executionHostId: 'local',
    prompt: 'opening text',
    launchOptions: { model: 'gemini-3.8-flash' }
  })
  await vi.waitFor(() => expect(mocks.call).toHaveBeenCalled())
  expect(createParams().options).toMatchObject({ model: 'gemini-3.8-flash', effort: 'low' })
})
