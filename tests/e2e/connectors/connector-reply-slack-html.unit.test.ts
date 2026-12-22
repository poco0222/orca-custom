import { afterEach, expect, it, vi } from 'vitest'
import { dispatch, type HandlerContext } from '../../../src/cli/dispatch/dispatch'
import { RuntimeClientError } from '../../../src/cli/runtime/connection/types'
import type { ConnectorReplyBody } from '../../../src/main/connector-cloud/connector-replies'
import type { StructuredAgentSessionHost } from '../../../src/main/native-chat/agent-session-wire/host/structured-agent-session-host'
import { setStructuredAgentSessionHost } from '../../../src/main/native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../../../src/main/runtime/orca-runtime'
import { RpcDispatcher } from '../../../src/main/runtime/rpc/dispatcher'
import { CONNECTOR_METHODS } from '../../../src/main/runtime/rpc/methods/connectors/connector'

const SESSION = '55555555-5555-4555-8555-555555555555'
const PRIVATE_PATH = ['', 'Users', 'example', 'project', 'file.ts'].join('/')
const FENCE = '```'
const html = (title: string, body: string, eol = '\n') =>
  ['<!doctype html>', `<html><head><title>${title}</title></head><body>${body}</body></html>`].join(
    eol
  )
const fence = (page: string, eol = '\n') => [`${FENCE}html`, page, FENCE].join(eol)
const scriptPage = (key: string, argument: string) =>
  html(
    'Build report',
    [
      `<button onclick="show('${argument}')">Show details</button>`,
      '<output id="details"></output>',
      '<script>',
      `const logs = { '${key}': 'Synthetic details' }`,
      'function show(path) {',
      "  document.getElementById('details').textContent = logs[path] ?? 'No matching report'",
      '}',
      '</script>'
    ].join('\n')
  )

afterEach(() => {
  setStructuredAgentSessionHost(null)
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function thread(source: 'github' | 'slack') {
  const bot = { id: 'report-bot', folderWorkspaceId: 'reports' }
  const worktreeId = `folder:${bot.folderWorkspaceId}`
  const host = {
    deps: {
      store: {
        getConversation: () => ({ location: { workspaceId: worktreeId } }),
        connectorReplies: () => null
      }
    },
    publishedWork: () => null
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: bot membership and reply acknowledgement only read these.
  setStructuredAgentSessionHost(host as unknown as StructuredAgentSessionHost)
  const inline: ConnectorReplyBody[] = []
  const runtime = {
    getRuntimeId: () => 'test-runtime',
    bots: { enabled: () => true, list: () => [bot] },
    getExternalConversationSeam: () => ({
      replyTarget: () => ({
        key: { source, externalId: source === 'github' ? 'acme/app#42' : 'T1:C1:1712.1:UBOT' },
        bot: { kind: 'bot', botId: bot.id },
        worktreeId,
        turnId: 2
      })
    }),
    getConnectorCloud: () => ({
      cloudFeatures: () => new Set(['actions', 'files.direct', 'reply.files']),
      reply: async (body: ConnectorReplyBody) => {
        inline.push(body)

        return { ok: true, value: { status: 'posted' } }
      }
    })
  }
  const rpc = new RpcDispatcher({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the reply dispatcher reads only these runtime seams.
    runtime: runtime as unknown as OrcaRuntimeService,
    methods: CONNECTOR_METHODS
  })
  const call = vi.fn(async (method: string, params: unknown) => {
    const response = await rpc.dispatch({ id: 'req', authToken: 'test-token', method, params })
    if (!response.ok) {
      throw new RuntimeClientError(response.error.code, response.error.message)
    }
    return response
  })
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  vi.stubEnv('ORCA_AGENT_SESSION_ID', SESSION)
  vi.stubEnv('ORCA_PANE_KEY', undefined)
  vi.stubEnv('ORCA_AGENT_PANE', undefined)
  vi.stubEnv('ORCA_CLI_CWD', undefined)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  const send = (text: string, flags: [string, string][] = []) =>
    dispatch(['bot', 'reply'], {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this command only uses call.
      client: { call } as unknown as HandlerContext['client'],
      cwd: process.cwd(),
      json: false,
      flags: new Map([['text', text], ...flags])
    })
  return { call, send, inline, fetch }
}

const reports = [
  fence(html('Build notes', '<p>Café ☕</p>', '\r\n'), '\r\n'),
  'Read both reports.',
  fence(html('Build notes', '<p>東京</p>'))
].join('\r\n')
const scripted = fence(scriptPage(PRIVATE_PATH, PRIVATE_PATH))

it.each([reports, scripted])(
  'refuses HTML in a historical Slack thread before any upload or fallback',
  async (text) => {
    const { send, inline, fetch, call } = thread('slack')
    await expect(send(text)).rejects.toMatchObject({ code: 'not_a_cloud_conversation' })
    expect(call).toHaveBeenCalledTimes(1)
    expect(call.mock.calls[0]?.[0]).toBe('connector.reply')
    expect(inline).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  }
)

it('refuses a legacy pagesAsFiles request without staging or posting', async () => {
  const { call, inline, fetch } = thread('slack')
  await expect(
    call('connector.reply', {
      sessionId: SESSION,
      replyId: 'direct',
      text: scripted,
      pagesAsFiles: true
    })
  ).rejects.toMatchObject({ code: 'not_a_cloud_conversation' })
  expect(inline).toEqual([])
  expect(fetch).not.toHaveBeenCalled()
})

it('does not stage an explicitly named attachment for a retired thread', async () => {
  const { send, inline, fetch } = thread('slack')
  await expect(send('Attached report.', [['file', 'report.html']])).rejects.toMatchObject({
    code: 'not_a_cloud_conversation'
  })
  expect(inline).toEqual([])
  expect(fetch).not.toHaveBeenCalled()
})

it.each([reports, scripted])(
  'preserves the original HTML and review notes inline on GitHub',
  async (text) => {
    const { send, inline, fetch, call } = thread('github')
    await send(text, [['note', 'src/file.ts:7:Check this line']])
    expect(call).toHaveBeenCalledTimes(1)
    expect(call.mock.calls[0]?.[1]).not.toHaveProperty('pagesAsFiles')
    expect(inline).toMatchObject([
      {
        conversation: { source: 'github', externalId: 'acme/app#42' },
        text,
        review: { comments: [{ path: 'src/file.ts', line: 7, body: 'Check this line' }] }
      }
    ])
    expect(fetch).not.toHaveBeenCalled()
  }
)
