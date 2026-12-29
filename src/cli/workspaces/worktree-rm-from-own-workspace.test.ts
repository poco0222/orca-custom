import { afterEach, expect, it, vi } from 'vitest'
import { runCliMain } from '../cli-main'
import { RuntimeClient } from '../runtime/client'
import type { RuntimeRequestSelection } from '../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import {
  FOLDER_WORKSPACE_UNIQUE_ID_MUTATION_RUNTIME_CAPABILITY,
  WORKTREE_REMOVE_REPLY_BEFORE_CALLER_STOP_RUNTIME_CAPABILITY
} from '../../shared/remote-runtime/protocol/worktree-runtime-capabilities'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  process.exitCode = undefined
})

const WORKTREE_ID = 'repo-1::/work/probe'

/** Runs `worktree rm` from a terminal inside the target against a host advertising `capabilities`. */
async function runRmFromOwnTerminal(
  selector: string,
  capabilities: string[],
  args: string[] = [],
  id = WORKTREE_ID
) {
  vi.stubEnv('ORCA_TERMINAL_HANDLE', 'term_self')
  vi.stubEnv('ORCA_PANE_KEY', '')
  vi.stubEnv('ORCA_AGENT_SESSION_ID', '')
  // Any of these makes the client remote, and a remote client never looks for its caller.
  vi.stubEnv('ORCA_ENVIRONMENT', '')
  vi.stubEnv('ORCA_PAIRING_CODE', '')
  vi.stubEnv('ORCA_REMOTE_PAIRING', '')
  // A foreign runtime source makes the caller someone else's, so the lookup is skipped.
  vi.stubEnv('ORCA_RUNTIME_SOURCE_ID', '')
  vi.stubEnv('ORCA_RUNTIME_SOURCE_INCARNATION', '')
  vi.stubEnv('ORCA_RUNTIME_SOURCE_PROFILE_PATH', '')
  let shown = false
  const sent: { method: string; params: unknown }[] = []
  vi.spyOn(RuntimeClient.prototype, 'call').mockImplementation(
    async (method, params, options?: { requestSelection?: RuntimeRequestSelection }) => {
      let result: unknown
      if (method === 'worktree.show') {
        result = {
          worktree: { id: shown ? 'other::/new' : id, path: '/work/probe', hostId: 'local' }
        }
        shown = true
      } else if (method === 'terminal.show') {
        const folder = selector.startsWith('folder:')
        result = {
          terminal: { worktreeId: folder ? selector : id, executionHostId: 'local' }
        }
      } else if (method === 'status.get') {
        result = { capabilities }
      } else if (method === 'worktree.rm') {
        // The transport asks for params once the host status arrives; a refusal stops the send.
        const selected = options?.requestSelection?.paramsForStatus({ capabilities }) ?? params
        sent.push({ method, params: selected })
        result = { removed: false, removing: true, stopsCaller: true }
      } else if (method === 'folderWorkspace.delete') {
        sent.push({ method, params })
        result = { deleted: false, removing: true, stopsCaller: true }
      } else {
        throw new Error(`unexpected ${method}`)
      }
      return { id: 'call', ok: true, result, _meta: { runtimeId: 'host' } }
    }
  )
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await runCliMain(['worktree', 'rm', '--worktree', selector, ...args], process.cwd())
  return sent
}

it('sends nothing to an older host that would stop the calling terminal before replying', async () => {
  expect(await runRmFromOwnTerminal(`id:${WORKTREE_ID}`, [])).toEqual([])
  expect(process.exitCode).toBe(1)

  vi.restoreAllMocks()
  process.exitCode = undefined
  expect(
    await runRmFromOwnTerminal('folder:f1', [
      FOLDER_WORKSPACE_UNIQUE_ID_MUTATION_RUNTIME_CAPABILITY
    ])
  ).toEqual([])
  expect(process.exitCode).toBe(1)
})

it('asks a capable host to answer before stopping the calling terminal, for worktrees and folders', async () => {
  const capable = [
    FOLDER_WORKSPACE_UNIQUE_ID_MUTATION_RUNTIME_CAPABILITY,
    WORKTREE_REMOVE_REPLY_BEFORE_CALLER_STOP_RUNTIME_CAPABILITY
  ]
  // Without replyBeforeCallerStop the host stops this terminal before it can answer (#47665).
  for (const selector of [`id:${WORKTREE_ID}`, 'folder:f1']) {
    vi.restoreAllMocks()
    const [request] = await runRmFromOwnTerminal(selector, capable)
    expect(request?.params).toMatchObject({ replyBeforeCallerStop: true })
    expect(process.exitCode).toBeUndefined()
  }
})

it('refuses --run-hooks on a host with only the caller protection', async () => {
  const sent = await runRmFromOwnTerminal(
    'branch:probe',
    [WORKTREE_REMOVE_REPLY_BEFORE_CALLER_STOP_RUNTIME_CAPABILITY],
    ['--run-hooks']
  )
  expect(sent).toEqual([])
  expect(process.exitCode).toBe(1)
})

const reply = WORKTREE_REMOVE_REPLY_BEFORE_CALLER_STOP_RUNTIME_CAPABILITY
const folderInstance = `${WORKTREE_ID}::workspace:12345678-1234-1234-1234-123456789abc`

it.each(['name:probe', 'branch:probe', 'issue:123', 'path:/work/probe'])(
  'removes only the first workspace shown for %s even if the selector changes owners',
  async (selector) => {
    const [request] = await runRmFromOwnTerminal(selector, [reply])
    expect(request?.params).toMatchObject({
      worktree: 'id:repo-1::/work/probe',
      hostId: 'local',
      replyBeforeCallerStop: true
    })
  }
)

it.each([
  [WORKTREE_ID, 'worktree.folder-setup.v1'],
  [folderInstance, 'worktree.archive-failure-blocking.v1']
])(
  'requires the archive guarantee specific to %s even with force and waiver',
  async (id, wrong) => {
    const sent = await runRmFromOwnTerminal(
      `id:${id}`,
      [reply, wrong],
      ['--run-hooks', '--force', '--allow-failed-archive-hook'],
      id
    )
    expect(sent).toEqual([])
    expect(process.exitCode).toBe(1)
  }
)

it.each([
  [WORKTREE_ID, 'worktree.archive-failure-blocking.v1'],
  [folderInstance, 'worktree.folder-setup.v1']
])('accepts the matching archive capability alone for %s', async (id, capability) => {
  const [request] = await runRmFromOwnTerminal(
    `id:${id}`,
    [reply, capability],
    ['--run-hooks', '--allow-failed-archive-hook'],
    id
  )
  expect(request?.params).toMatchObject({
    worktree: `id:${id}`,
    runHooks: true,
    allowFailedArchiveHook: true
  })
})
