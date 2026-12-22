// A teammate's Connectors tab lists what the owner's lists: the rows come from the agent as
// `bots.list` gives it and from its tools, each read through the real dispatcher.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { Bot } from '../../../shared/bot-types'
import type { BotOwnTool, BotTools, BotToolProblem } from '../../../shared/bot-tools'
import { botConnectorEntries } from '../../../shared/bots/bot-connector-entries'
import { BOTS_SHARE_WORKSPACES_CAPABILITY } from '../../../shared/bot-runtime-capabilities'
import { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { RpcCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { ALL_RPC_METHODS } from '../../runtime/rpc/methods/rpc-method-registry'
import { botShareCallerScopeOf } from '../../runtime/rpc/server/pairing/device-principal'
import type { BotShareDevice } from '../../runtime/rpc/server/pairing/bot-share-device-store'
import type * as BotToolsHost from '../bot-tools-host'
import type * as BotToolsFile from '../bot-tools-file'
import { botShareMethodNames } from '../../runtime/rpc/methods/rpc-method-share'
import { teammateMethodClass } from './teammate-rules'
import { makeTestBot } from '../bot.test-fixture'
import { ownerWindowProbe } from './owner-window-probe.test-support'
vi.mock('../bot-tools-host', async (importOriginal) => ({
  ...(await importOriginal<typeof BotToolsHost>()),
  listBotTools: vi.fn(async (): Promise<BotTools> => ({
    agent: 'claude',
    own: [
      {
        name: 'vercel',
        detail: 'https://mcp.vercel.com/?key=k',
        remote: true,
        signIn: { state: 'signed-in', limited: false }
      }
    ],
    inherited: []
  })),
  botToolProblems: vi.fn(async (): Promise<Record<string, BotToolProblem>> => ({}))
}))
vi.mock('../bot-tools-file', async (importOriginal) => ({
  ...(await importOriginal<typeof BotToolsFile>()),
  readBotToolServers: vi.fn(async () => [])
}))

const AGENT: Bot = makeTestBot({
  id: 'bot-shared',
  agent: 'claude',
  folderWorkspaceId: 'home-shared',
  members: [{ id: 'U1', name: 'Sam', source: 'slack', workspaceId: 'T1' }],
  slack: { appId: 'A1', teamId: 'T1', ownerUserId: 'owner-user' },
  slackApps: [
    { appId: 'A1', teamId: 'T1', ownerUserId: 'owner-user' },
    { appId: 'A2', teamId: 'T2', ownerUserId: 'owner-user' }
  ],
  linear: { workspaceId: 'L1', workspaceName: 'Acme', urlKey: 'acme' },
  linearWorkspaces: [{ workspaceId: 'L1', workspaceName: 'Acme', urlKey: 'acme' }],
  github: { removedInstallationIds: ['9'] }
})
const device: BotShareDevice = {
  deviceId: 'share-device',
  scope: 'runtime',
  devicePublicKeyB64: '',
  pairedAt: 1,
  botId: AGENT.id,
  accountId: 'acct-mate'
}
const TEAMMATE = botShareCallerScopeOf(device, [BOTS_SHARE_WORKSPACES_CAPABILITY])
const CHATS_ONLY = botShareCallerScopeOf(device, [])
const OWNER: RpcCallerScope = { kind: 'owner' }

let runtime: OrcaRuntimeService
let dispatcher: RpcDispatcher

/** A partial fake: only the fields the code under test reads. */
function fake<T>(value: unknown): T {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a test fake carries only the fields the code under test reads.
  return value as T
}

beforeEach(() => {
  runtime = new OrcaRuntimeService(fake({ getBots: () => [AGENT], getSettings: () => ({}) }))
  vi.spyOn(runtime.bots, 'list').mockReturnValue([AGENT])
  dispatcher = new RpcDispatcher({ runtime, methods: ALL_RPC_METHODS })
})

afterEach(() => {
  vi.restoreAllMocks()
})

async function call(scope: RpcCallerScope, method: string, params: unknown): Promise<unknown> {
  const response = await dispatcher.dispatch(
    { id: 'r', authToken: '', method, params },
    {
      callerScope: scope,
      pairedDeviceId: 'share-device',
      clientKind: 'runtime',
      caller: { kind: 'paired-device', deviceId: 'share-device' }
    }
  )
  if (!response.ok) {
    throw new Error(`${method}: ${response.error.message}`)
  }
  return response.result
}

const Listed = z.object({ bots: z.array(z.unknown()).min(1) })
const ToolsAnswer = z.object({ own: z.array(z.unknown()) })
const ProblemsAnswer = z.object({ problems: z.record(z.string(), z.unknown()) })

/** The Connectors rows as a window on `scope` builds them; the cloud-read services answer alike. */
async function connectorsSeenBy(scope: RpcCallerScope) {
  // The owner's window lists the host's own record.
  const bot =
    scope === OWNER ? AGENT : fake<Bot>(Listed.parse(await call(scope, 'bots.list', {})).bots[0])
  const botId = { botId: AGENT.id }
  const own = fake<BotOwnTool[]>(ToolsAnswer.parse(await call(scope, 'bots.tools.list', botId)).own)
  const problems = fake<Record<string, BotToolProblem>>(
    ProblemsAnswer.parse(await call(scope, 'bots.tools.problems', botId)).problems
  )
  const rows = botConnectorEntries(bot, {
    slack: (teamId) => ({ workspace: `Slack ${teamId}`, needsOwner: false, updateNeeded: false }),
    linearNeedsOwner: () => false,
    github: {
      installations: [
        { installationId: '7', accountLogin: 'acme', repositories: null },
        { installationId: '9', accountLogin: 'removed-org', repositories: null }
      ],
      needsOwner: false
    },
    google: null,
    composio: { key: undefined, added: false, unread: false, connections: [] },
    tools: { own, problems },
    words: {
      webhooks: 'Webhooks',
      viaComposio: 'via Composio',
      composioApps: 'Apps',
      titleSeparator: ' · '
    }
  })
  return rows.map(({ kind, key, title, needsOwner }) => ({ kind, key, title, needsOwner }))
}

it('lists the host’s connectors and their status for a teammate as for the owner', async () => {
  const owners = await connectorsSeenBy(OWNER)
  expect(owners.map((row) => row.key)).toEqual([
    'slack:T1',
    'slack:T2',
    'linear:L1',
    'github:7',
    'webhooks',
    'app:vercel'
  ])
  // Reading them sends the owner's window, desktop and phones nothing.
  const probe = ownerWindowProbe(runtime, fake({}), 'folder:home-shared')
  try {
    expect(await connectorsSeenBy(TEAMMATE)).toEqual(owners)
    expect(await connectorsSeenBy(CHATS_ONLY)).toEqual(owners)
    // The held-mail set is sent whole to any newly attached window (the probe's).
    expect(probe.relays.filter((relay) => relay.name !== 'sleepingMailChanged')).toEqual([])
  } finally {
    probe.close()
  }
})

it('never hands a teammate the link owner’s account or a tool’s address', async () => {
  const seen = JSON.stringify([
    await call(TEAMMATE, 'bots.list', {}),
    await call(TEAMMATE, 'bots.tools.list', { botId: AGENT.id })
  ])
  expect(seen).not.toContain('owner-user')
  expect(seen).not.toContain('mcp.vercel.com')
})

it('shares the agent’s own connector methods by its id alone, and none of the calls its chats make', () => {
  const connectors = /^(bots\.(composio|googleSetup|slack|tools)|google|webhooks)\./
  expect(
    botShareMethodNames()
      .filter((name) => connectors.test(name))
      .sort()
  ).toEqual([
    'bots.tools.add',
    'bots.tools.cancelProblems',
    'bots.tools.connect',
    'bots.tools.context',
    'bots.tools.details',
    'bots.tools.finishSignIn',
    'bots.tools.list',
    'bots.tools.problems',
    'bots.tools.remove',
    'bots.tools.setHostMcpServers',
    'bots.tools.signIn.start',
    'bots.tools.signInStatus',
    'bots.tools.update',
    'webhooks.list'
  ])
  // An agent's own Google and webhook calls stay its own.
  for (const method of ['google.gmail.send', 'google.drive.read', 'webhooks.call']) {
    expect(teammateMethodClass(method)).toBe('refused')
  }
})

/** Whether a teammate's call is refused at the door; null once it reaches its handler (whatever it answers). */
async function refusalOf(method: string, params: unknown): Promise<string | null> {
  const response = await dispatcher.dispatch(
    { id: 'r', authToken: '', method, params },
    {
      callerScope: TEAMMATE,
      pairedDeviceId: 'share-device',
      clientKind: 'runtime',
      caller: { kind: 'paired-device', deviceId: 'share-device' }
    }
  )
  const refused =
    !response.ok &&
    (response.error.code === 'forbidden' || response.error.message === 'method_not_found')
  return refused ? 'refused' : null
}

it('holds a teammate’s connector calls made as the owner’s to the shared agent', async () => {
  expect(await refusalOf('bots.tools.list', { botId: 'owners-other-agent' })).toBe('refused')
  expect(await refusalOf('bots.tools.list', { botId: AGENT.id })).toBeNull()
  // A webhook of an agent this host doesn't share, and calls outside the agent scope.
  expect(await refusalOf('webhooks.pause', { hookId: 'wh_0123456789abcdef', paused: true })).toBe(
    'refused'
  )
  // Account-wide actions reach the owner's other agents too, so they stay his, even named for this one.
  for (const method of [
    'bots.connect.start',
    'bots.connect.wait',
    'bots.connect.cancel',
    'bots.connect.redeem',
    'bots.github.unlink',
    'bots.github.setDefaultBot'
  ]) {
    expect([method, await refusalOf(method, { botId: AGENT.id })]).toEqual([method, 'refused'])
  }
})

it('answers a teammate’s agent update with their own copy, never the share list', async () => {
  const saved: Bot = {
    ...AGENT,
    chatSessionId: 'owners-home',
    shares: [
      { kind: 'invite', shareId: 'share-bo', email: 'bo@example.com', addedAt: 1 },
      {
        kind: 'account',
        shareId: 'share-mate',
        accountId: 'acct-mate',
        name: 'Mate',
        email: 'mate@example.com',
        addedAt: 1,
        acceptedAt: 2,
        homeSessionId: 'mates-home'
      }
    ]
  }
  vi.spyOn(runtime.bots, 'update').mockResolvedValue(saved)
  const answer = z
    .object({ bot: z.looseObject({ chatSessionId: z.string() }) })
    .parse(await call(TEAMMATE, 'bots.update', { botId: AGENT.id, updates: { name: 'Renamed' } }))
  expect(JSON.stringify(answer)).not.toContain('bo@example.com')
  expect(answer.bot).not.toHaveProperty('shares')
  expect(answer.bot.chatSessionId).toBe('mates-home')
})

it('refuses a teammate’s bots.update changes to Who can ask removals, mirrors, or connector bindings', async () => {
  const updateSpy = vi.spyOn(runtime.bots, 'update')
  const removedConnectors = [
    { removeMember: { id: 'U1', source: 'slack' } },
    { removeMembers: [{ id: 'U1', source: 'slack' }] },
    { slackMirror: true },
    { telegramMirror: true },
    { slack: { appId: 'A1', teamId: 'T-OTHER' } },
    { slackApps: [{ appId: 'A1', teamId: 'T-OTHER' }] },
    { linear: { workspaceId: 'W-OTHER', workspaceName: 'Other' } },
    { linearWorkspaces: [{ workspaceId: 'W-OTHER', workspaceName: 'Other' }] },
    { discordServers: [{ guildId: '123456789012345678', guildName: 'Other' }] },
    { larkApps: [{ appId: 'L1', region: 'lark' }] }
  ]
  for (const updates of removedConnectors) {
    await expect(call(TEAMMATE, 'bots.update', { botId: AGENT.id, updates })).rejects.toThrow(
      'Only GitHub connector bindings and members can be changed.'
    )
  }
  for (const updates of [
    { removeMember: { id: '123', source: 'github' } },
    { removeMembers: [{ id: '123', source: 'github' }] },
    { github: { removedInstallationIds: [] } }
  ]) {
    await expect(call(TEAMMATE, 'bots.update', { botId: AGENT.id, updates })).rejects.toThrow(
      /Only (?:the|your) owner/
    )
  }
  expect(updateSpy).not.toHaveBeenCalled()
})
