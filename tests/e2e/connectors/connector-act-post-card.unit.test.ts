import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { main } from '../../../src/cli/index'
import { RuntimeRpcFailureError } from '../../../src/cli/runtime/connection/types'
import type { StructuredAgentSessionHost } from '../../../src/main/native-chat/agent-session-wire/host/structured-agent-session-host'
import { setStructuredAgentSessionHost } from '../../../src/main/native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../../../src/main/runtime/orca-runtime'
import { RpcDispatcher } from '../../../src/main/runtime/rpc/dispatcher'
import { CONNECTOR_ACT_METHOD } from '../../../src/main/runtime/rpc/methods/connector-act'

const { callRuntime } = vi.hoisted(() => ({ callRuntime: vi.fn() }))
vi.mock('../../../src/cli/runtime/client', () => ({
  RuntimeClient: class {
    call = callRuntime
  }
}))
vi.mock(
  '../../../src/main/runtime/rpc/methods/orchestration/messaging/bot-request-outcome',
  () => ({
    noteBotRequestPost: async () => {}
  })
)

const SESSION = '55555555-5555-4555-8555-555555555555'
const CARD_FILE = 'deploy card.json'
const CARD = { title: 'Deploy #42', blocks: [{ type: 'text', text: 'Checks passed.' }] }

afterEach(() => {
  setStructuredAgentSessionHost(null)
  callRuntime.mockReset()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

async function fixture(hello: () => string[] = () => ['actions', 'post.card']) {
  const cwd = await mkdtemp(join(tmpdir(), 'slack-post-card-'))
  onTestFinished(() => rm(cwd, { recursive: true, force: true }))
  await writeFile(join(cwd, CARD_FILE), JSON.stringify(CARD))
  vi.stubEnv('ORCA_AGENT_SESSION_ID', SESSION)
  vi.stubEnv('ORCA_AGENT_SESSION_TOOL_TOKEN', undefined)
  vi.stubEnv('ORCA_SHARED_TOOL_PROCESS_PROVIDER', undefined)
  vi.stubEnv('ORCA_TERMINAL_HANDLE', undefined)
  vi.stubEnv('ORCA_CLI_CWD', undefined)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the bot lookup only reads the session's workspace.
  setStructuredAgentSessionHost({
    deps: { store: { getConversation: () => ({ location: { workspaceId: 'folder:bot-home' } }) } }
  } as unknown as StructuredAgentSessionHost)
  const sends: unknown[] = []
  const runtime = {
    getRuntimeId: () => 'runtime',
    bots: { enabled: () => true, list: () => [{ id: 'bot', folderWorkspaceId: 'bot-home' }] },
    lookAround: { botOfTidyUp: () => null, botOfLook: () => null },
    getExternalConversationSeam: () => undefined,
    getConnectorCloud: () => ({
      status: () => 'ok',
      cloudFeatures: () => new Set(hello()),
      call: async (path: string, body: unknown) => {
        sends.push({ path, body })
        return { ok: true, value: { ok: true, result: { queued: true } } }
      }
    })
  }
  const rpc = new RpcDispatcher({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the connector action reads only these runtime seams.
    runtime: runtime as unknown as OrcaRuntimeService,
    methods: [CONNECTOR_ACT_METHOD]
  })
  callRuntime.mockImplementation(async (method: string, params: unknown) => {
    const response = await rpc.dispatch({ id: 'test', authToken: 'test', method, params })
    if (!response.ok) {
      throw new RuntimeRpcFailureError(response)
    }
    return response
  })
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const run = async (...args: string[]): Promise<unknown> => {
    const exitCode = process.exitCode
    try {
      await main(['slack', 'post', ...args, '--environment', 'local', '--json'], cwd)
      return JSON.parse(log.mock.lastCall![0])
    } finally {
      process.exitCode = exitCode
    }
  }
  return { run, rpc, cwd, sends }
}

const retired = { ok: false, error: { code: 'invalid_argument' } }

it('rejects Slack commands before contacting the runtime or reading a card', async () => {
  const { run, cwd, sends } = await fixture()
  expect(await run('#deploys', '--card-file', CARD_FILE)).toMatchObject(retired)
  expect(await run('user:U1', 'Intro', '--card-file', CARD_FILE)).toMatchObject(retired)
  expect(await run('slack:T1:C1:123.456', 'Thanks')).toMatchObject(retired)
  await writeFile(join(cwd, CARD_FILE), '{bad json')
  expect(await run('#deploys', '--card-file', CARD_FILE, '--at', '+30m')).toMatchObject(retired)
  expect(callRuntime).not.toHaveBeenCalled()
  expect(sends).toEqual([])
})

it.each([false, true])(
  'rejects retired card payloads even on GitHub (cloud advertises cards: %s)',
  async (advertised) => {
    const { rpc, sends } = await fixture(() =>
      advertised ? ['actions', 'post.card'] : ['actions']
    )
    for (const { ref, args } of [
      { ref: '#deploys', args: { card: CARD } },
      { ref: 'slack:T1:C1:123.456', args: { text: 'Thanks' } },
      { ref: 'acme/app#42', args: { card: CARD } },
      { ref: 'acme/app#42', args: { card: CARD, postAt: 1_900_000_000 } }
    ]) {
      expect(
        await rpc.dispatch({
          id: 'card',
          authToken: 'test',
          method: 'connector.act',
          params: { sessionId: SESSION, verb: 'post', ref, args }
        })
      ).toMatchObject({ ok: false, error: { code: 'connector_invalid_request' } })
    }
    expect(sends).toEqual([])
  }
)

it('keeps the text-only GitHub post wire format', async () => {
  const { rpc, sends } = await fixture(() => ['actions'])
  const args = { text: 'Thanks', postId: 'post-42' }
  const ref = 'acme/app#42'
  expect(
    await rpc.dispatch({
      id: 'text',
      authToken: 'test',
      method: 'connector.act',
      params: { sessionId: SESSION, verb: 'post', ref, args }
    })
  ).toMatchObject({ ok: true })
  expect(sends).toEqual([
    {
      path: '/v1/connector/actions',
      body: { v: 1, botId: 'bot', verb: 'post', ref, turnFor: 'none', args }
    }
  ])
})

it('does not consume stdin for retired card commands', async () => {
  const { run, sends } = await fixture()
  const input = Readable.from(['unused'])
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the CLI only uses the readable stream interface.
  vi.spyOn(process, 'stdin', 'get').mockReturnValue(input as typeof process.stdin)
  expect(await run('#deploys', '--card-file', CARD_FILE, '--text-file', '-')).toMatchObject(retired)
  expect(input.readableDidRead).toBe(false)
  expect(callRuntime).not.toHaveBeenCalled()
  expect(sends).toEqual([])
})
