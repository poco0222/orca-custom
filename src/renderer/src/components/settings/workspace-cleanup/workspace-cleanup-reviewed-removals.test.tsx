// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStore } from '@/store'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import {
  getDefaultWorkspaceCleanupRules,
  type WorkspaceCleanupRules
} from '../../../../../shared/workspace-cleanup/workspace-cleanup-policy'
import type { WorkspaceCleanupPreviewRow } from '../../../../../shared/workspace-cleanup/workspace-cleanup-run'
import { useWorkspaceCleanupChangeFlow } from './use-workspace-cleanup-change-flow'
import { WorkspaceCleanupRuleChangeDialog } from './workspace-cleanup-rule-change-dialog'
import WorkspaceCleanupSetupDialog from './WorkspaceCleanupSetupDialog'

vi.mock('@/runtime/rpc/calls/runtime-rpc-call', async (load) => ({
  ...(await load<object>()),
  callRuntimeRpc: vi.fn()
}))

const row = (
  name: string,
  overrides: Partial<WorkspaceCleanupPreviewRow> = {}
): WorkspaceCleanupPreviewRow => ({
  worktreeId: `repo::/repo/${name}`,
  repoId: 'repo',
  repoName: 'repo',
  displayName: name,
  branch: `branch-${name}`,
  path: `/repo/${name}`,
  evaluation: { action: 'delete', reason: 'merged' },
  ...overrides
})
const inFolder = (name: string) => row(name, { folderKey: 'folder:shared' })

const off = getDefaultWorkspaceCleanupRules()
const mergedOn: WorkspaceCleanupRules = { ...off, merged: { enabled: true } }

// What the host matches now for any rules that turn 'merged' on.
let matching: WorkspaceCleanupPreviewRow[] = []
const pin = vi.fn(async () => ({ ok: true as const }))

beforeEach(() => {
  pin.mockClear()
  vi.mocked(callRuntimeRpc).mockReset()
  vi.mocked(callRuntimeRpc).mockImplementation(async (_target, method, params) => {
    if (method === 'workspaceCleanup.preview') {
      const on = JSON.stringify(params).includes('"merged":{"enabled":true}')
      return { evaluatedAt: 0, rows: on ? matching : [] }
    }
    return { status: 'done', deleted: 1, freedBytes: 0, kept: 0 }
  })
  useAppStore.setState({
    settings: { ...getDefaultSettings('/home/me'), workspaceCleanupPolicy: off },
    updateWorktreeMeta: pin
  })
})

afterEach(() => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

type Change = {
  when: string
  shown: WorkspaceCleanupPreviewRow[]
  now: WorkspaceCleanupPreviewRow[]
}
const unreviewed: Change[] = [
  {
    when: 'the checkout switched branch',
    shown: [row('a')],
    now: [row('a', { branch: 'branch-b' })]
  },
  {
    when: 'an archive became a delete',
    shown: [row('a', { evaluation: { action: 'archive', reason: 'merged' } })],
    now: [row('a')]
  },
  {
    when: 'a folder lost a member',
    shown: ['a', 'b', 'c'].map(inFolder),
    now: ['b', 'c'].map(inFolder)
  },
  { when: 'another workspace matched', shown: [row('a')], now: [row('a'), row('b')] }
]

async function openSetup(shown: WorkspaceCleanupPreviewRow[]) {
  matching = shown
  render(
    <TooltipProvider>
      <WorkspaceCleanupSetupDialog />
    </TooltipProvider>
  )
  fireEvent.click(screen.getAllByRole('switch')[0])
  await screen.findByText(new RegExp(`${shown.length} will be deleted`))
}
const applied = () =>
  vi
    .mocked(callRuntimeRpc)
    .mock.calls.filter(([, method]) => method === 'workspaceCleanup.applyRules')
    .map(([, , params]) => params)
const clickApply = async () => {
  const button = screen.getByRole('button', { name: 'Apply' })
  await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false))
  const before = vi.mocked(callRuntimeRpc).mock.calls.length
  fireEvent.click(button)
  // Cancel stays disabled until the run has applied the rules or stopped for another review.
  const cancel = screen.getByRole('button', { name: 'Cancel' })
  expect(cancel.hasAttribute('disabled')).toBe(true)
  await waitFor(() =>
    expect(vi.mocked(callRuntimeRpc).mock.calls.length).toBeGreaterThan(before + 1)
  )
  await waitFor(() => expect(cancel.hasAttribute('disabled')).toBe(false))
}

it.each(unreviewed)('setup applies nothing until reviewed again when $when', async (change) => {
  await openSetup(change.shown)
  matching = change.now
  await clickApply()
  expect(applied()).toEqual([])

  await clickApply()
  expect(applied()).toMatchObject([
    {
      worktreeIds: change.now.map((r) => r.worktreeId),
      expectedBranches: Object.fromEntries(change.now.map((r) => [r.worktreeId, r.branch]))
    }
  ])
})

it('setup leaves out a reviewed workspace that stopped matching', async () => {
  await openSetup([row('a'), row('b')])
  matching = [row('b')]
  await clickApply()
  expect(applied()).toMatchObject([
    { worktreeIds: [row('b').worktreeId], expectedBranches: { [row('b').worktreeId]: 'branch-b' } }
  ])
})

async function openChangeFlow(shown: WorkspaceCleanupPreviewRow[]) {
  const save = vi.fn(async () => true)
  matching = shown
  const { result } = renderHook(() =>
    useWorkspaceCleanupChangeFlow<WorkspaceCleanupRules, WorkspaceCleanupRules>({
      owner: { kind: 'local' },
      readBaseline: async () => off,
      shouldPreview: () => true,
      previewPair: async () => [
        { evaluatedAt: 0, rows: matching },
        { evaluatedAt: 0, rows: [] }
      ],
      save
    })
  )
  await act(async () => {
    await result.current.applyChange({
      buildNext: () => mergedOn,
      request: () => ({ kind: 'enable', ruleTitle: 'Merged' }),
      pendingKey: 'merged'
    })
  })
  const confirm = (keep: WorkspaceCleanupPreviewRow[] = []) =>
    act(() => result.current.dialogProps.onConfirm(keep))
  return { result, save, confirm }
}

it.each(unreviewed)('settings save nothing until reviewed again when $when', async (change) => {
  const { result, save, confirm } = await openChangeFlow(change.shown)
  matching = change.now
  await confirm()
  expect(save).not.toHaveBeenCalled()
  expect(result.current.dialogProps.request?.rows).toEqual(change.now)

  await confirm()
  expect(save).toHaveBeenCalledTimes(1)
})

it('settings pin nothing and save nothing when a kept folder member left its folder', async () => {
  const [a, b, c] = ['a', 'b', 'c'].map(inFolder)
  const { save, confirm } = await openChangeFlow([a, b, c])
  matching = [b, c]
  await confirm([a])
  expect(pin).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
})

it('settings save at once when the matches only shrank', async () => {
  const { save, confirm } = await openChangeFlow([row('a'), row('b')])
  matching = [row('b')]
  await confirm()
  expect(save).toHaveBeenCalledTimes(1)
})

it('settings keep a workspace the user pinned before the list refreshed', async () => {
  const { result, confirm } = await openChangeFlow([row('a'), row('b')])
  const dialog = () => (
    <TooltipProvider>
      <WorkspaceCleanupRuleChangeDialog {...result.current.dialogProps} />
    </TooltipProvider>
  )
  const { rerender } = render(dialog())
  fireEvent.click(screen.getByRole('button', { name: 'Pin and keep a' }))
  matching = [row('a'), row('b', { branch: 'branch-c' })]
  await confirm()
  rerender(dialog())
  expect(screen.getByRole('button', { name: 'Pin and keep a' }).getAttribute('aria-pressed')).toBe(
    'true'
  )
  expect(screen.getByText('branch-c')).toBeTruthy()
  expect(screen.getByText('1 will be deleted')).toBeTruthy()

  act(() => result.current.dialogProps.onCancel())
  rerender(dialog())
  await act(() =>
    result.current.applyChange({
      buildNext: () => mergedOn,
      request: () => ({ kind: 'enable', ruleTitle: 'Merged' })
    })
  )
  rerender(dialog())
  expect(screen.getByRole('button', { name: 'Pin and keep a' }).getAttribute('aria-pressed')).toBe(
    'false'
  )
})
