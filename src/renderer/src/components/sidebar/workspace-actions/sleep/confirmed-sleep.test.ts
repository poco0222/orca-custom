import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { captureConfirmedSleep, sleepConfirmedWorktrees } from './confirmed-sleep'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

const ID = 'repo::/ws/a'
const sleep = vi.fn(async () => [])

function copy(hostId: ExecutionHostId, instanceId: string | undefined = hostId): Worktree {
  return makeWorktree({ id: ID, repoId: 'repo', path: '/ws/a', hostId, instanceId })
}

function list(...copies: Worktree[]): void {
  useAppStore.setState({ worktreesByRepo: { repo: copies } })
}

/** What the user confirmed, with this Mac's copy picked and its terminals running here. */
function confirmWith(...copies: Worktree[]) {
  list(...copies)
  return captureConfirmedSleep(useAppStore.getState(), [copies[0]])
}

const self = { kind: 'self' }
const onB = { kind: 'environment', environmentId: 'b' }

beforeEach(() => {
  vi.stubGlobal('window', { api: { worktrees: { sleep } } })
  useAppStore.setState({ activeWorktreeId: ID, activeWorkspaceExecutionHostId: 'local' })
})

afterEach(() => {
  useAppStore.setState(useAppStore.getInitialState(), true)
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('sleeps every copy the user confirmed', async () => {
  const confirmed = confirmWith(copy('local'), copy('runtime:b'))
  await sleepConfirmedWorktrees(confirmed)
  expect(sleep).toHaveBeenCalledExactlyOnceWith({
    targets: [{ worktreeId: ID, terminalHost: self, chatHosts: [self, onB] }],
    markChatsAsleep: true
  })
})

// The second case has no dialog: a lone copy sleeps on a short timer after the menu closes.
it.each([
  ['the dialog', [copy('local'), copy('runtime:b')]],
  ['the menu timer', [copy('local')]]
])('asks again when another host publishes the id behind %s', async (_name, copies) => {
  const confirmed = confirmWith(...copies)
  list(...copies, copy('runtime:c'))
  await sleepConfirmedWorktrees(confirmed)
  expect(sleep).not.toHaveBeenCalled()
  const { activeModal, modalData } = useAppStore.getState()
  expect(activeModal).toBe('confirm-sleep-twin')
  expect(modalData.hostIds).toContain('runtime:c')
})

it.each([
  ['recreated', copy('runtime:b', 'recreated')],
  ['no longer provably the same', { ...copy('runtime:b'), instanceId: undefined }]
])('sleeps nothing when a confirmed copy is %s', async (_name, current) => {
  const confirmed = confirmWith(copy('local'), copy('runtime:b'))
  list(copy('local'), current)
  await sleepConfirmedWorktrees(confirmed)
  expect(sleep).not.toHaveBeenCalled()
})

it('still sleeps the rest when a confirmed host disconnects', async () => {
  const confirmed = confirmWith(copy('local'), copy('runtime:b'))
  list(copy('local'))
  await sleepConfirmedWorktrees(confirmed)
  expect(sleep).toHaveBeenCalledExactlyOnceWith({
    targets: [{ worktreeId: ID, terminalHost: self, chatHosts: [self] }],
    markChatsAsleep: true
  })
})
