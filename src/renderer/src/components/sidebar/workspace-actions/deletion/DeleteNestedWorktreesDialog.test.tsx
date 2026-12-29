// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import type { GitWorktreeInfo, Worktree } from '../../../../../../shared/worktree/types'
import { DeleteNestedWorktreesDialog } from './DeleteNestedWorktreesDialog'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

function row(path: string, instanceId: string): Worktree {
  return makeWorktree({ id: `repo::${path}`, repoId: 'repo', path, hostId: 'local', instanceId })
}

const parent = row('/ws/parent', 'parent')
const nested = row('/ws/parent/nested', 'nested')
const plan: GitWorktreeInfo[] = [nested, parent].map(({ path, head, branch }) => ({
  path,
  head,
  branch,
  isBare: false,
  isMainWorktree: false
}))
const previewNestedRemoval = vi.fn(async () => plan)
let hookTrustPrompt: Promise<void>
let sent: number

function list(...rows: Worktree[]): void {
  useAppStore.setState({ worktreesByRepo: { repo: rows } })
}

beforeEach(() => {
  Object.assign(window, { api: { worktrees: { previewNestedRemoval } } })
  hookTrustPrompt = Promise.resolve()
  sent = 0
  list(parent, nested)
  useAppStore.setState({
    repos: [{ id: 'repo', path: '/ws', displayName: 'repo', badgeColor: '', addedAt: 1 }],
    fetchAllWorktrees: async () => [],
    removeWorktree: async (_target, _force, options) => {
      await hookTrustPrompt
      try {
        options?.assertBeforeDispatch?.()
      } catch (error) {
        return { ok: false, error: String(error) }
      }
      sent += 1
      return { ok: true }
    }
  })
  render(
    <DeleteNestedWorktreesDialog confirmed={parent} worktreeName="parent" dismissToast={() => {}} />
  )
})

afterEach(() => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
  vi.clearAllMocks()
})

async function reviewPlan(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: 'Delete all' }))
  await screen.findByText(nested.path)
  return screen.getByRole('button', { name: 'Delete' })
}

it('deletes the parent and nested worktrees that were reviewed', async () => {
  fireEvent.click(await reviewPlan())
  await waitFor(() => expect(sent).toBe(1))
})

it('does not open a review for a parent recreated since the refusal', () => {
  list(row('/ws/parent', 'recreated'), nested)
  fireEvent.click(screen.getByRole('button', { name: 'Delete all' }))
  expect(previewNestedRemoval).not.toHaveBeenCalled()
})

it.each([
  ['parent', [row('/ws/parent', 'recreated'), nested]],
  ['nested worktree', [parent, row('/ws/parent/nested', 'recreated')]]
])(
  'deletes nothing when the %s is recreated behind the review or trust prompt',
  async (_, rows) => {
    const confirm = await reviewPlan()
    list(...rows)
    fireEvent.click(confirm)
    await waitFor(() => expect(screen.queryByText(nested.path)).toBeNull())
    expect(sent).toBe(0)

    list(parent, nested)
    const prompt = Promise.withResolvers<void>()
    hookTrustPrompt = prompt.promise
    fireEvent.click(await reviewPlan())
    list(...rows)
    prompt.resolve()
    await screen.findByRole('button', { name: 'Delete all' })
    expect(sent).toBe(0)
  }
)
