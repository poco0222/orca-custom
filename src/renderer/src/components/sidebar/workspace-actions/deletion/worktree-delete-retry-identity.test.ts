import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import type { RemoveWorktreeOptions } from '@/store/slices/worktrees/teardown/worktree-removal-options'
import type { WorktreeForceDeleteReason } from '../../../../../../shared/worktree/removal/removal'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { showDeleteWorktreeFailureToast } from './delete-worktree-failure-toast'
import { runWorktreeDeletesInParallel } from './worktree-delete-execution'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), info: vi.fn(), dismiss: vi.fn() } }))
vi.mock('./delete-worktree-failure-toast', () => ({ showDeleteWorktreeFailureToast: vi.fn() }))

const ID = 'repo::/ws/feature'
/** Requests that passed the pre-dispatch check, i.e. would have reached the host. */
let sent: { force: boolean | undefined; options: RemoveWorktreeOptions | undefined }[]
let hookTrustPrompt: Promise<void>
let refusal: { error: string; reason: WorktreeForceDeleteReason | null; waiveHook?: boolean }

function row(overrides: Partial<Worktree> = {}): Worktree {
  return makeWorktree({
    id: ID,
    repoId: 'repo',
    path: '/ws/feature',
    hostId: 'local',
    ...overrides
  })
}

function list(...rows: Worktree[]): void {
  useAppStore.setState({ worktreesByRepo: { repo: rows } })
}

beforeEach(() => {
  sent = []
  hookTrustPrompt = Promise.resolve()
  refusal = { error: 'refused', reason: 'dirty' }
  useAppStore.setState({
    removeWorktree: async (_target, force, options) => {
      await hookTrustPrompt
      try {
        options?.assertBeforeDispatch?.()
      } catch (error) {
        return { ok: false, error: String(error) }
      }
      sent.push({ force, options })
      if (sent.length > 1) {
        return { ok: true }
      }
      useAppStore.setState({
        deleteStateByWorktreeId: {
          [ID]: {
            isDeleting: false,
            error: refusal.error,
            canForceDelete: !refusal.waiveHook,
            forceDeleteReason: refusal.reason,
            canWaiveArchiveHook: refusal.waiveHook
          }
        }
      })
      return { ok: false, error: refusal.error }
    }
  })
})

afterEach(() => {
  useAppStore.setState(useAppStore.getInitialState(), true)
  vi.clearAllMocks()
})

/** Deletes `target`, which the host refuses, and returns the buttons its failure toast offers. */
async function refusedDelete(target: Worktree) {
  list(target)
  await runWorktreeDeletesInParallel([target])
  expect(sent).toHaveLength(1)
  return vi.mocked(showDeleteWorktreeFailureToast).mock.calls[0][0]
}

async function settle(): Promise<void> {
  await vi.waitFor(() => Promise.resolve())
  await Promise.resolve()
}

it('force-deletes the checkout the refusal was about', async () => {
  const toast = await refusedDelete(row({ instanceId: 'original' }))
  toast.onForceDelete()
  await settle()
  expect(sent[1]?.force).toBe(true)
})

it.each(['onForceDelete', 'onDeleteAnyway'] as const)(
  '%s never reaches a checkout recreated at the same path',
  async (retry) => {
    const toast = await refusedDelete(row({ instanceId: 'original' }))
    list(row({ instanceId: 'recreated' }))
    toast[retry]()
    await settle()
    expect(sent).toHaveLength(1)
  }
)

it('stops a retry whose checkout is recreated while the hook trust prompt is open', async () => {
  const toast = await refusedDelete(row({ instanceId: 'original' }))
  const prompt = Promise.withResolvers<void>()
  hookTrustPrompt = prompt.promise
  toast.onForceDelete()
  list(row({ instanceId: 'recreated' }))
  prompt.resolve()
  await settle()
  expect(sent).toHaveLength(1)
})

// An older host stamps nothing, so equal ids and paths prove nothing: the user confirms the current row.
it.each([undefined, 'backfilled'])(
  'asks again instead of force-deleting when the refused row had no instance (now %s)',
  async (instanceId) => {
    const toast = await refusedDelete(row())
    list(row({ instanceId }))
    toast.onForceDelete()
    await settle()
    expect(sent).toHaveLength(1)
    const { activeModal, modalData } = useAppStore.getState()
    expect(activeModal).toBe('delete-worktree')
    expect(modalData.worktreeDeleteIdentities).toEqual([{ id: ID, instanceId, hostId: 'local' }])
  }
)

it('still clears a leftover directory whose row has left the list', async () => {
  refusal = { error: 'refused', reason: 'orphan-directory' }
  const toast = await refusedDelete(row({ instanceId: 'original' }))
  list()
  toast.onForceDelete()
  await settle()
  expect(sent[1]?.force).toBe(true)
})

it('does not retry a vanished row that was not a leftover', async () => {
  const toast = await refusedDelete(row({ instanceId: 'original' }))
  list()
  toast.onForceDelete()
  await settle()
  expect(sent).toHaveLength(1)
})

it('carries a waived archive hook to the reconfirmed workspace, not to its descendants', async () => {
  refusal = { error: 'refused', reason: null, waiveHook: true }
  const toast = await refusedDelete(row())
  toast.onDeleteAnyway()
  const { archiveHookWaivedFor } = useAppStore.getState().modalData
  if (typeof archiveHookWaivedFor !== 'string') {
    throw new Error('the reconfirmation lost the waiver')
  }
  const child = row({ id: 'repo::/ws/child', path: '/ws/child' })
  list(row(), child)
  await runWorktreeDeletesInParallel([row(), child], { archiveHookWaivedFor })
  expect(sent.slice(1).map(({ options }) => options?.allowFailedArchiveHook === true)).toEqual([
    true,
    false
  ])
})

it('never reaches a recreated checkout that is hidden from the sidebar', async () => {
  refusal = { error: 'refused', reason: 'orphan-directory' }
  const toast = await refusedDelete(row({ instanceId: 'original' }))
  useAppStore.setState({
    worktreesByRepo: { repo: [] },
    detectedWorktreesByRepo: {
      repo: {
        repoId: 'repo',
        authoritative: true,
        source: 'git',
        worktrees: [
          {
            ...row({ instanceId: 'recreated' }),
            ownership: 'external',
            selectedCheckout: false,
            visible: false
          }
        ]
      }
    }
  })
  toast.onForceDelete()
  await settle()
  expect(sent).toHaveLength(1)
})
