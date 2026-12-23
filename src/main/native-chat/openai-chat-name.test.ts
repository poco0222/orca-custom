import { computeAgentSessionPayloadFingerprint } from '../../shared/agent-session/lifecycle/operations/agent-session-mutation-envelope'
import { structuredAgentSessionMessageSendMutation } from '../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { getMainHttpClient, setMainHttpClient } from '../network/http-client'
import { agentLaunchSurfaceFactory } from '../runtime/rpc/methods/agent-launch/agent-launch-surfaces'
import { AUTOMATION_AGENT_CALLER } from '../automations/launch/automation-run-operation'
import { setStructuredAgentSessionHost } from './agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { randomUUID } from 'node:crypto'
import { codexProviderHandle } from '../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import type { AgentMessageSource } from '../../shared/agent-session/journal/agent-session-message-source'
import { afterEach, expect, it, vi } from 'vitest'
import { createStructuredChatNamingHandler } from './structured-chat-naming'
import { generateOpenAiChatName } from './conversation-naming/openai-chat-name'
import {
  createRestTestRig,
  acceptedDispatch,
  REST_TEST_CALLER,
  type RestTestRig
} from './agent-session-wire/host/testing/structured-agent-session-rest-test-rig.test-fixture'
import { createTestParams } from './agent-session-wire/host/testing/structured-agent-session-create.test-fixture'
import {
  HOST_TEST_NOW,
  hostTestOperationId,
  hostTestMessage
} from './agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { createStructuredAgentSessionLogger } from './agent-session-wire/host/structured-agent-session-logger'

let rig: RestTestRig
afterEach(async () => {
  setStructuredAgentSessionHost(null)
  vi.useRealTimers()
  await rig?.dispose()
})
async function setup() {
  vi.useFakeTimers({ toFake: ['Date'], now: HOST_TEST_NOW })
  const settings = { openAiChatNamingEnabledAt: 1 }
  const pending = new Map<string, (value: { name: string } | { exhausted: true } | null) => void>()
  const calls: string[] = []
  const cli: string[] = []
  const naming = createStructuredChatNamingHandler({
    getStore: () => rig.store,
    getSettings: () => settings,
    now: () => HOST_TEST_NOW,
    readFirstPrompt: (id, at, proof) => rig.host.namingPrompt(id, at, proof),
    readJournalFirstPrompt: (id) => rig.host.namingPrompt(id),
    isWorkerChat: (record) => record.sessionId.startsWith('excluded-'),
    workerTaskTitle: (record) =>
      record.sessionId.startsWith('excluded-') ? { title: 'Local title' } : null,
    workerNamingTask: (id, dispatch) =>
      id !== 'excluded-peer' && dispatch.startsWith('dispatch')
        ? {
            id: id === 'unverified' ? 'other-task' : 'task',
            spec: dispatch === 'dispatch' ? 'Fix login' : dispatch,
            title: 'Existing task title'
          }
        : undefined,
    generateOpenAi: (prompt) =>
      new Promise((resolve) => {
        calls.push(prompt)
        pending.set(prompt, resolve)
      }),
    generate: async (_, prompt) => {
      cli.push(prompt)
      return null
    },
    pauseOpenAi: () => {
      settings.openAiChatNamingEnabledAt = -1
    },
    onNamed: () => {},
    logger: createStructuredAgentSessionLogger()
  })
  rig = await createRestTestRig({ conversationNaming: naming, onSessionStatusChanged: naming })
  const acquire = rig.adapter.acquire.getMockImplementation()!
  rig.adapter.acquire.mockImplementation(async (input) => {
    const result = await acquire(input)
    return {
      ...result,
      link: result.link && { ...result.link, handle: codexProviderHandle(randomUUID()) }
    }
  })
  async function create(sessionId: string, text: string, batch = 1, worker = false) {
    const body: ReturnType<typeof hostTestMessage> & { from?: AgentMessageSource } =
      hostTestMessage(text)
    if (worker) {
      body.from = {
        kind: 'agent',
        senders: [],
        orchestration: { message: 'task', runId: 'run', taskId: 'task', dispatchId: 'dispatch' }
      }
    }
    const firstMessage = { body, clientMessageId: `msg-${sessionId}` }
    const result = await rig.host.create(
      REST_TEST_CALLER,
      createTestParams(
        firstMessage,
        batch ? { openAiNaming: { batch, dispatchId: worker ? 'dispatch' : undefined } } : {},
        sessionId
      ),
      { firstMessage }
    )
    if (!result.ok) {
      throw new Error(JSON.stringify(result.refusal))
    }
  }
  return { naming, calls, pending, settings, create, cli }
}

it('keeps the local title for excluded dispatches and sends nothing before opt-in', async () => {
  const { create, settings, calls, cli } = await setup()
  await create('excluded-peer', 'private instructions', 0, true)
  await vi.waitFor(() =>
    expect(rig.store.getRecord('excluded-peer')?.conversationName).toBe('Local title')
  )
  settings.openAiChatNamingEnabledAt = Number.MAX_SAFE_INTEGER
  await create('excluded-earlier', 'private instructions', 1, true)
  await vi.waitFor(() =>
    expect(rig.store.getRecord('excluded-earlier')?.conversationName).toBe('Local title')
  )
  expect(calls).toEqual([])
  expect(cli).toEqual([])
})

it('excludes a background Automation before founding without excluding an ordinary local CLI launch', async () => {
  const { calls, pending, naming } = await setup()
  setStructuredAgentSessionHost(rig.host)
  const template = createTestParams()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this host fixture supplies only the workspace and tab services used by the surface factory.
  const runtime = {
    ensureStructuredAgentSessionHost: async () => {},
    resolveStructuredAgentSessionCreateIntent: async () => ({
      location: template.location,
      provider: template.provider,
      agent: template.agent,
      runtimeKind: 'native',
      accountHome: template.accountHome
    }),
    bots: { list: () => [] },
    teammateChatList: () => null,
    publishStructuredAgentSessionTab: async () => {}
  } as unknown as OrcaRuntimeService
  for (const automation of [true, false]) {
    const sessionId = automation ? 'automation-chat' : 'ordinary-chat'
    const surfaces = agentLaunchSurfaceFactory({
      runtime,
      caller: AUTOMATION_AGENT_CALLER,
      agentLaunchPolicy: automation ? { automation: true } : undefined
    })
    await surfaces.createStructuredSession({
      worktreeId: template.location.workspaceId,
      agent: 'codex',
      sessionId,
      firstMessage: {
        clientMessageId: `msg-${sessionId}`,
        body: hostTestMessage(automation ? 'Private schedule' : 'Ordinary prompt')
      }
    })
  }
  await vi.waitFor(() => expect(calls).toEqual(['Ordinary prompt']))
  pending.get('Ordinary prompt')!(null)
  await vi.waitFor(() => expect(naming.activeSessionIds()).toEqual([]))
  expect(rig.store.getRecord('automation-chat')?.openAiNaming).toBeUndefined()
  expect(rig.store.getRecord('automation-chat')?.conversationName).toBe('Private schedule')
  expect(calls).toEqual(['Ordinary prompt'])
})
it('consumes the first accepted task once per chat, allows simultaneous names and preserves manual names', async () => {
  const { create, naming, calls, pending, cli } = await setup()
  await create('ordinary', 'Plan release')
  await vi.waitFor(() => expect(calls).toEqual(['Plan release']))
  await create('session-worker', 'private orchestration preamble', 1, true)
  await vi.waitFor(() => expect(calls).toEqual(['Plan release', 'Fix login']))
  expect(rig.store.getRecord('session-worker')?.conversationName).toBe('Existing task title')
  expect(rig.store.getRecord('session-worker')?.openAiNaming?.consumed).toBe(true)
  expect(await naming.setProviderName('ordinary', 'Provider')).toBe(false)
  await naming.setUserName('ordinary', 'Personal', 'rename')
  pending.get('Plan release')!({ name: 'Late' })
  pending.get('Fix login')!({ name: 'Login' })
  await vi.waitFor(() => expect(naming.activeSessionIds()).toEqual([]))
  expect(rig.store.getRecord('ordinary')?.conversationName).toBe('Personal')
  expect(rig.store.getRecord('session-worker')?.conversationName).toBe('Login')
  expect(await naming.setProviderName('session-worker', 'Provider')).toBe(false)
  expect(cli).toEqual([])
  await rig.restart()
  expect(rig.store.getRecord('session-worker')?.openAiNaming?.consumed).toBe(true)
  expect(rig.store.getRecord('session-worker')?.namedWorkerDispatches).toEqual(['dispatch'])
  expect(
    await rig.store.compareAndSetConversationName(
      'session-worker',
      'Duplicate',
      undefined,
      null,
      undefined,
      { batch: 1, dispatchId: 'dispatch', claim: true }
    )
  ).toBeNull()
  expect(calls).toHaveLength(2)
})

it('keeps the seed and pauses only the exhausted batch, skipping unmarked conversations', async () => {
  const { create, naming, calls, pending, settings } = await setup()
  await create('session-old', 'Historical text', 0)
  await vi.waitFor(() =>
    expect(rig.store.getRecord('session-old')?.conversationName).toBe('Historical text')
  )
  await create('session-first', 'First')
  await vi.waitFor(() => expect(calls).toEqual(['First']))
  settings.openAiChatNamingEnabledAt = 2
  pending.get('First')!({ exhausted: true })
  await new Promise((resolve) => setImmediate(resolve))
  expect(settings.openAiChatNamingEnabledAt).toBe(2)
  await create('session-next', 'Next', 2)
  await vi.waitFor(() => expect(calls).toEqual(['First', 'Next']))
  pending.get('Next')!({ exhausted: true })
  await vi.waitFor(() => expect(settings.openAiChatNamingEnabledAt).toBe(-1))
  expect(rig.store.getRecord('session-next')?.conversationName).toBe('Next')
  expect(naming.activeSessionIds()).toEqual([])
})
it('drops results after re-enabling, preserves failed seeds and never sends an unverified worker preamble', async () => {
  const { create, calls, pending, settings, naming } = await setup()
  await create('unverified', 'private instructions', 1, true)
  await create('session-stale', 'Old batch')
  await vi.waitFor(() => expect(calls).toEqual(['Old batch']))
  settings.openAiChatNamingEnabledAt = 2
  pending.get('Old batch')!({ name: 'Stale result' })
  await create('session-failed', 'Fallback', 2)
  await vi.waitFor(() => expect(calls).toEqual(['Old batch', 'Fallback']))
  pending.get('Fallback')!(null)
  await vi.waitFor(() => expect(naming.activeSessionIds()).toEqual([]))
  expect(rig.store.getRecord('session-stale')?.conversationName).toBe('Old batch')
  expect(rig.store.getRecord('session-failed')?.conversationName).toBe('Fallback')
  expect(rig.store.getRecord('unverified')?.conversationName).toBeUndefined()
  expect(rig.store.getRecord('unverified')?.openAiNaming?.consumed).toBeUndefined()
  expect(rig.store.getRecord('unverified')?.namedWorkerDispatches).toBeUndefined()
})
it('keeps handoffs and dispatch envelopes out of ordinary chat requests', async () => {
  const { create, calls, pending, naming, cli } = await setup()
  await create(
    'session-continuation',
    'Continue work from the prior Orca session using the context below.\nThe prior provider session is read-only context; do not resume or modify it.\n\nSession: Existing handoff\nOld transcript'
  )
  await create(
    'session-preamble',
    'You are working inside Orca, a multi-agent IDE. You are a dispatched worker.\nPrivate'
  )
  await create('session-control', 'Control')
  await vi.waitFor(() => expect(calls).toEqual(['Control']))
  pending.get('Control')!(null)
  await vi.waitFor(() => expect(naming.activeSessionIds()).toEqual([]))
  expect(calls).toEqual(['Control'])
  expect(cli).toEqual([])
  expect(rig.store.getRecord('session-continuation')?.conversationName).toBe('Existing handoff')
  expect(rig.store.getRecord('session-preamble')?.conversationName).toMatch(
    /^You are working inside Orca/
  )
  for (const id of ['session-continuation', 'session-preamble']) {
    expect(rig.store.getRecord(id)?.openAiNaming?.consumed).toBe(true)
    expect(await naming.setProviderName(id, 'Late provider')).toBe(false)
  }
})
it('distinguishes throttling and spend limits from credit exhaustion without retry', async () => {
  const codes = [
    'rate_limit_exceeded',
    'project_spend_limit_exceeded',
    'organization_spend_limit_exceeded',
    'insufficient_quota',
    'credit_balance_exhausted'
  ]
  const run = () =>
    generateOpenAiChatName(
      'Name me',
      () => true,
      async () => 'fake',
      async () =>
        Response.json(
          { error: { code: codes.shift(), type: 'insufficient_quota' } },
          { status: 429 }
        )
    )
  expect(await run()).toBeNull()
  expect(await run()).toBeNull()
  expect(await run()).toBeNull()
  expect(await run()).toEqual({ exhausted: true })
  expect(await run()).toEqual({ exhausted: true })
  expect(codes).toEqual([])
})

it('sends only bounded task text to the official chat endpoint without reasoning or storage', async () => {
  const requests: unknown[] = []
  const previous = getMainHttpClient()
  setMainHttpClient({
    proxySession: () => null,
    fetch: async (url, init) => {
      requests.push({
        url,
        credentials: init?.credentials,
        redirect: init?.redirect,
        body: JSON.parse(String(init?.body))
      })
      return Response.json({ choices: [{ message: { content: 'Short title' } }] })
    }
  })
  try {
    const result = await generateOpenAiChatName(
      'a'.repeat(2001),
      () => true,
      async () => 'fake'
    )
    expect(result).toEqual({ name: 'Short title' })
  } finally {
    setMainHttpClient(previous)
  }
  expect(requests).toEqual([
    {
      url: 'https://api.openai.com/v1/chat/completions',
      redirect: 'error',
      credentials: 'omit',
      body: {
        model: 'gpt-5.6-luna',
        reasoning_effort: 'none',
        store: false,
        max_completion_tokens: 64,
        messages: [
          { role: 'system', content: expect.any(String) },
          { role: 'user', content: 'a'.repeat(2000) }
        ]
      }
    }
  ])
})

it('names accepted redispatches even behind an unfinished request and ignores personal messages', async () => {
  const { create, calls, pending, naming } = await setup()
  const sessionId = 'session-worker'
  await create(sessionId, 'private envelope', 1, true)
  await vi.waitFor(() => expect(calls).toEqual(['Fix login']))
  async function send(dispatchId?: string) {
    const result = await rig.host.send(
      REST_TEST_CALLER,
      structuredAgentSessionMessageSendMutation({
        sessionId,
        clientOperationId: hostTestOperationId(),
        expectedRuntimeFence: rig.store.getRecord(sessionId)!.lease.runtimeFence,
        body: {
          ...hostTestMessage('private'),
          ...(dispatchId
            ? {
                from: {
                  kind: 'agent',
                  senders: [],
                  orchestration: { message: 'task', runId: 'run', taskId: 'task', dispatchId }
                }
              }
            : {})
        }
      })
    )
    expect(result).toMatchObject({ ok: true })
  }
  await send('dispatch-two')
  await send()
  await vi.waitFor(() => expect(calls).toEqual(['Fix login', 'dispatch-two']))
  expect(rig.store.getRecord(sessionId)?.conversationName).toBe('Existing task title')
  for (const guard of [
    { batch: 1, dispatchId: 'dispatch' },
    { batch: 2, dispatchId: 'dispatch-two' }
  ]) {
    expect(
      await rig.store.compareAndSetConversationName(
        sessionId,
        'Stale',
        'Existing task title',
        null,
        undefined,
        guard
      )
    ).toBeNull()
  }
  pending.get('Fix login')!({ name: 'Late' })
  pending.get('dispatch-two')!(null)
  await vi.waitFor(() => expect(naming.activeSessionIds()).toEqual([]))
  expect(rig.store.getRecord(sessionId)?.conversationName).toBe('Existing task title')
  await send('dispatch-two')
  await send('dispatch-three')
  await vi.waitFor(() => expect(calls).toEqual(['Fix login', 'dispatch-two', 'dispatch-three']))
  await naming.setUserName(sessionId, 'Personal', 'rename')
  pending.get('dispatch-three')!({ name: 'Late' })
  await send('dispatch-four')
  expect(rig.store.getRecord(sessionId)?.conversationName).toBe('Personal')
  expect(calls).toHaveLength(3)
})

it('never uses a dispatched task envelope as a prompt after clear, even before acceptance', async () => {
  const { create, calls, pending, cli, naming } = await setup()
  const sessionId = 'cleared-worker'
  await create(sessionId, 'Previous conversation', 0)
  await vi.waitFor(() =>
    expect(rig.store.getRecord(sessionId)?.conversationName).toBe('Previous conversation')
  )
  await rig.restart()
  const fence = () => rig.store.getRecord(sessionId)!.lease.runtimeFence
  expect(
    await rig.host.conversationCommand(REST_TEST_CALLER, {
      envelope: {
        sessionId,
        clientOperationId: hostTestOperationId(),
        expectedRuntimeFence: fence(),
        payloadFingerprint: computeAgentSessionPayloadFingerprint({
          method: 'agentSession.conversationCommand',
          sessionId,
          fields: { command: 'clear' }
        })
      },
      command: 'clear'
    })
  ).toMatchObject({ ok: true })
  const gate = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  rig.adapter.dispatch.mockImplementationOnce(async () => {
    started.resolve()
    await gate.promise
    return acceptedDispatch()
  })
  const sending = rig.host.send(
    REST_TEST_CALLER,
    structuredAgentSessionMessageSendMutation({
      sessionId,
      clientOperationId: hostTestOperationId(),
      expectedRuntimeFence: fence(),
      body: {
        ...hostTestMessage('Private dispatch instructions'),
        from: {
          kind: 'agent',
          senders: [],
          orchestration: { message: 'task', runId: 'run', taskId: 'task', dispatchId: 'dispatch' }
        }
      }
    })
  )
  try {
    await started.promise
    expect(await rig.host.namingPrompt(sessionId, HOST_TEST_NOW)).toBe('')
    expect(await rig.host.namingPrompt(sessionId)).toBe('')
    expect(rig.store.getRecord(sessionId)?.conversationName).toBeUndefined()
    expect(calls).toEqual([])
  } finally {
    gate.resolve()
    await sending
  }
  await vi.waitFor(() => expect(calls).toEqual(['Fix login']))
  expect(await rig.host.namingPrompt(sessionId, HOST_TEST_NOW)).toBe('')
  expect(await rig.host.namingPrompt(sessionId)).toBe('')
  pending.get('Fix login')!(null)
  await vi.waitFor(() => expect(naming.activeSessionIds()).toEqual([]))
  expect(rig.store.getRecord(sessionId)?.conversationName).toBe('Existing task title')
  expect(cli).toEqual([])
})
