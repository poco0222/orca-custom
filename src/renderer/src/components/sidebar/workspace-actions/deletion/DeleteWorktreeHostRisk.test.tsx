// @vitest-environment happy-dom

import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import DeleteWorktreeDialog from './DeleteWorktreeDialog'
import { resolveDeleteTargetGitContext } from './use-delete-worktree-status-hydration'

const readStatus = vi.fn(async () => ({ entries: [], conflictOperation: 'unknown' as const }))
const scanLocalFiles = vi.fn(async () => ({
  count: 0,
  samplePaths: [],
  paths: [],
  complete: true
}))

const repo: Repo = { id: 'repo', path: '/ws', displayName: 'repo', badgeColor: '', addedAt: 1 }

beforeEach(() => {
  Object.assign(window, { api: { git: { status: readStatus, atRiskLocalFiles: scanLocalFiles } } })
})

afterEach(() => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
  vi.clearAllMocks()
})

async function openDialog(target: Partial<Worktree>, repos: Repo[]): Promise<void> {
  const worktree = makeWorktree({ id: 'repo::/ws/a', repoId: 'repo', path: '/ws/a', ...target })
  useAppStore.setState({
    repos,
    worktreesByRepo: { repo: [worktree] },
    activeModal: 'delete-worktree',
    modalData: { worktreeId: worktree.id }
  })
  render(<DeleteWorktreeDialog />)
  await waitFor(() => expect(document.body.textContent).toContain('Delete feature?'))
}

// The folder project shares the Git project's id on another host, and is listed last.
it.each<[string, Partial<Worktree>, Repo[]]>([
  ['this Mac', { hostId: 'local' }, [repo, { ...repo, kind: 'folder', connectionId: 'box' }]],
  ['an unstamped row', {}, [repo, { ...repo, kind: 'folder', connectionId: 'box' }]],
  [
    'an SSH host',
    { hostId: 'ssh:box' },
    [
      { ...repo, connectionId: 'box' },
      { ...repo, kind: 'folder' }
    ]
  ],
  ['a host with no project row', { hostId: 'ssh:gone' }, [{ ...repo, kind: 'folder' }]]
])('checks a Git worktree on %s for changes before deleting it', async (_name, target, repos) => {
  await openDialog(target, repos)
  await waitFor(() => expect(readStatus).toHaveBeenCalled())
  expect(scanLocalFiles).toHaveBeenCalled()
  expect(document.body.textContent).not.toContain('folder on disk is kept')
})

it('keeps promising the folder stays for a folder workspace', async () => {
  await openDialog({ hostId: 'local' }, [
    { ...repo, kind: 'folder' },
    { ...repo, connectionId: 'box' }
  ])
  expect(document.body.textContent).toContain('folder on disk is kept')
  expect(readStatus).not.toHaveBeenCalled()
})

it("reads a paired server's nested SSH worktree on that server", () => {
  const target = makeWorktree({
    id: 'repo::/ws/a',
    repoId: 'repo',
    path: '/ws/a',
    hostId: 'ssh:box',
    runtimeOwnerEnvironmentId: 'server'
  })
  // This app has its own connection to a target with the same name.
  const repos: Repo[] = [
    { ...repo, connectionId: 'box' },
    { ...repo, executionHostId: 'runtime:server', connectionId: 'box' }
  ]
  expect(resolveDeleteTargetGitContext(target, repos)).toMatchObject({
    target: { kind: 'environment', environmentId: 'server' },
    connectionId: 'box'
  })
})
