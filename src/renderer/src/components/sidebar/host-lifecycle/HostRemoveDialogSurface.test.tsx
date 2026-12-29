// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { toSshExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { clearSshHostWorkspaces } from './ssh-host-remove-workspaces'
import { HostRemoveDialog } from './HostRemoveDialogSurface'

vi.mock('./ssh-host-remove-workspaces', () => ({
  clearSshHostWorkspaces: vi.fn(async () => ({ failedIds: [] }))
}))

const hostId = toSshExecutionHostId('ssh-1')
const repo: Repo = {
  id: 'r1',
  path: '/repo',
  displayName: 'repo',
  kind: 'git',
  badgeColor: '#000',
  addedAt: 0,
  connectionId: 'ssh-1',
  executionHostId: hostId
}
const removeTarget = vi.fn(async () => undefined)
let releaseCheck = (): void => {}
const checkRemoveTarget = vi.fn(() => new Promise<void>((resolve) => (releaseCheck = resolve)))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('api', { ssh: { removeTarget, checkRemoveTarget } })
  useAppStore.setState({
    repos: [repo],
    worktreesByRepo: { r1: [makeWorktree({ id: 'wt-1', repoId: 'r1', hostId })] }
  })
  render(
    <HostRemoveDialog
      open
      onOpenChange={() => {}}
      hostId={hostId}
      label="box"
      target={{ kind: 'ssh', targetId: 'ssh-1' }}
    />
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

const advanced = () => screen.getByRole('button', { name: 'Advanced' })
const option = () => screen.getByRole('switch', { hidden: true })
const keepsWorkspaces = () => screen.queryByText(/stay in Orca/) !== null

it('forgets no workspace once the option is folded away', async () => {
  fireEvent.click(advanced())
  fireEvent.click(option())
  expect(keepsWorkspaces()).toBe(false)
  fireEvent.click(advanced())
  expect(option().closest('[inert]')).not.toBeNull()
  expect(keepsWorkspaces()).toBe(true)

  fireEvent.click(screen.getByRole('button', { name: 'Remove host' }))
  await waitFor(() => expect(removeTarget).toHaveBeenCalledWith({ id: 'ssh-1' }))
  expect(clearSshHostWorkspaces).not.toHaveBeenCalled()
})

it('forgets workspaces while the option is shown on, and locks it during the request', async () => {
  fireEvent.click(advanced())
  fireEvent.click(option())
  fireEvent.click(screen.getByRole('button', { name: 'Remove host' }))
  await waitFor(() => expect(checkRemoveTarget).toHaveBeenCalled())
  fireEvent.click(option())
  expect(option().getAttribute('aria-checked')).toBe('true')

  releaseCheck()
  await waitFor(() => expect(removeTarget).toHaveBeenCalled())
  expect(clearSshHostWorkspaces).toHaveBeenCalledTimes(1)
})
