// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import type { RuntimeTerminalAttention } from '../../../../../shared/terminal/runtime/runtime-terminal-contracts'
import { makePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { provideLayoutFrameTerminalPanes } from '@/runtime/workspace-layout/frames/layout-frame-terminal-panes'
import { queueValidatedCodexBulkRestarts } from './codex-bulk-restart-execution'
import { sweepUnclaimedCodexPaneRestarts } from './detached/codex-detached-pane-restart'
import { useReadyPaneAccountRestarts } from './use-ready-pane-account-restarts'

const PANES = [1, 2, 3, 4, 5].map((n) => ({
  ptyId: `pty-${n}`,
  tabId: `tab-${n}`,
  leafId: `${n}1111111-1111-4111-8111-111111111111`
}))
const IDLE: RuntimeTerminalAttention = { shownRemotely: false, lastInputAt: 500 }

let attention: Record<string, RuntimeTerminalAttention> = {}
/** When set, the host answers only once this settles. */
let hostAnswer: Promise<void> | null = null
const spawn = vi.fn<(options: { tabId: string }) => Promise<{ id: string }>>()

function queueAsIdle(count: number, nextAccountId = 'acct-b'): void {
  queueValidatedCodexBulkRestarts(useAppStore.getState(), {
    originPtyId: null,
    destinationAccount: { id: nextAccountId, label: 'B' },
    survivors: PANES.slice(0, count).map((pane) => ({
      ...pane,
      worktreeId: 'wt-a',
      runtimeLaneKey: 'local|host',
      wasBusyOrUncertain: false,
      wasFresh: false
    }))
  })
}

const pendingPtyIds = () => Object.keys(useAppStore.getState().pendingPaneAccountRestarts)
const notice = (ptyId: string) => useAppStore.getState().codexRestartNoticeByPtyId[ptyId]

/** The mounted executor over one pane; `restarted` lists what it restarted, and whether with focus. */
function mountPane({ ptyId, tabId, leafId }: (typeof PANES)[number]) {
  const restarted: { focus: boolean }[] = []
  const bindings = { [leafId]: ptyId }
  const manager = { getPanes: () => [{ id: 1, leafId }] }
  const args = {
    consumePendingPaneAccountRestart: useAppStore.getState().consumePendingPaneAccountRestart,
    managerRef: { current: manager },
    paneTransportsRef: { current: new Map([[1, { getPtyId: () => ptyId }]]) },
    tabId,
    worktreeId: 'wt-a',
    buildAccountRestartStartup: () => ({ command: 'codex resume' }),
    handleRestartPane: (_paneId: number, _startup: unknown, options: { focus: boolean }) =>
      restarted.push(options),
    panePtyLayoutBindings: bindings
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test fixture supplies only the pane fields this executor reads.
  const hook = renderHook(() => useReadyPaneAccountRestarts(args as never))
  return { restarted, unmount: hook.unmount, rerender: () => hook.rerender() }
}

beforeEach(() => {
  attention = Object.fromEntries(PANES.map(({ ptyId }) => [ptyId, IDLE]))
  hostAnswer = null
  spawn.mockReset()
  Object.assign(window, {
    api: {
      codexAccounts: { listStalePanes: async () => [], forgetStalePanes: async () => {} },
      pty: {
        spawn,
        kill: async () => {},
        getTerminalAttention: async (ids: string[]) => {
          await hostAnswer
          return Object.fromEntries(
            ids.flatMap((id) => (attention[id] ? [[id, attention[id]]] : []))
          )
        }
      }
    }
  })
  provideLayoutFrameTerminalPanes({
    holdsTerminalPane: () => true,
    terminalTab: (_worktreeId, tabId) => {
      const panes = PANES.filter((pane) => pane.tabId === tabId)
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test fixture supplies only the pane facts restart ownership reads.
      return { terminal: { panes } } as never
    }
  })
  useAppStore.setState(useAppStore.getInitialState(), true)
  const repo = { id: 'repo-1', name: 'repo-1', path: '/repo' }
  const worktree = { id: 'wt-a', repoId: 'repo-1', path: '/repo/wt-a' }
  useAppStore.setState({
    settings: {
      ...getDefaultSettings('/tmp'),
      activeCodexManagedAccountId: 'acct-b',
      activeCodexManagedAccountIdsByRuntime: { host: 'acct-b', wsl: {} }
    },
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test fixture supplies only repo fields read by restart startup helpers.
    repos: [repo as never],
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test fixture supplies only worktree fields read by restart startup helpers.
    worktreesByRepo: { 'repo-1': [worktree as never] },
    tabsByWorktree: {
      'wt-a': PANES.map(({ ptyId, tabId }) => ({
        id: tabId,
        worktreeId: 'wt-a',
        title: tabId,
        customTitle: null,
        color: null,
        sortOrder: 0,
        createdAt: 1,
        // A saved shell keeps the replacement in this window's own spawn.
        shellOverride: 'zsh',
        ptyId
      }))
    },
    ptyIdsByTabId: Object.fromEntries(PANES.map(({ ptyId, tabId }) => [tabId, [ptyId]])),
    terminalLayoutsByTabId: Object.fromEntries(
      PANES.map(({ ptyId, tabId, leafId }) => [
        tabId,
        {
          root: { type: 'leaf' as const, leafId },
          ptyIdsByLeafId: { [leafId]: ptyId },
          activeLeafId: leafId,
          expandedLeafId: null
        }
      ])
    ),
    codexRestartNoticeByPtyId: Object.fromEntries(
      PANES.map(({ ptyId }) => [
        ptyId,
        {
          previousAccountLabel: 'A',
          nextAccountLabel: 'B',
          previousAccountId: 'acct-a',
          nextAccountId: 'acct-b',
          laneKey: 'host'
        }
      ])
    ),
    agentStatusByPaneKey: acceptedAgentStatuses(
      PANES.map(({ tabId, leafId }) => {
        const paneKey = makePaneKey(tabId, leafId)
        return [
          paneKey,
          {
            state: 'done' as const,
            prompt: '',
            updatedAt: 1000,
            stateStartedAt: 900,
            turnEndedAt: 1000,
            agentType: 'codex' as const,
            paneKey,
            tabId,
            stateHistory: [],
            providerSession: { key: 'session_id' as const, id: `sess-${tabId}`, cwd: '/repo/wt-a' }
          }
        ]
      })
    )
  })
})
afterEach(cleanup)

it('leaves a queued background pane alone once a phone types into it while it waits for a slot', async () => {
  const finish: Record<string, () => void> = {}
  spawn.mockImplementation(
    ({ tabId }) => new Promise((resolve) => (finish[tabId] = () => resolve({ id: `new-${tabId}` })))
  )
  queueAsIdle(5)
  const resweep = (): void => void sweepUnclaimedCodexPaneRestarts(resweep)
  resweep()
  await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(4))
  expect(pendingPtyIds()).toEqual(['pty-5'])

  attention['pty-5'] = { shownRemotely: false, lastInputAt: 2000 }
  Object.values(finish).forEach((settle) => settle())
  await vi.waitFor(() => expect(pendingPtyIds()).toEqual([]))

  expect(spawn.mock.calls.map(([options]) => options.tabId)).not.toContain('tab-5')
  expect(notice('pty-5')).toMatchObject({ nextAccountId: 'acct-b' })
  expect(notice('pty-5')?.restartRequested).toBeUndefined()
})

it.each([
  ['a phone opened', () => (attention['pty-1'] = { ...IDLE, shownRemotely: true })],
  ['the host no longer answers for', () => delete attention['pty-1']]
])('asks again instead of restarting a mounted pane %s after it was queued', async (_, change) => {
  queueAsIdle(1)
  change()
  const { restarted } = mountPane(PANES[0])
  await act(async () => {})

  expect(restarted).toEqual([])
  expect(pendingPtyIds()).toEqual([])
  expect(notice('pty-1')).toMatchObject({ nextAccountId: 'acct-b' })
  expect(notice('pty-1')?.restartRequested).toBeUndefined()
})

it('restarts a still-idle mounted pane once, without focus, when its tab re-renders mid-check', async () => {
  let answer = (): void => {}
  hostAnswer = new Promise((resolve) => (answer = resolve))
  queueAsIdle(1)
  const { restarted, rerender } = mountPane(PANES[0])
  rerender()
  await act(async () => answer())

  expect(restarted).toEqual([{ focus: false }])
  expect(pendingPtyIds()).toEqual([])
})

it.each([
  ['kept on its account', () => useAppStore.getState().cancelPendingCodexRestart('pty-1'), true],
  [
    'moved to another account',
    () =>
      useAppStore.getState().invalidateCodexNoticesForAccountChange({
        isLaneInScope: () => true,
        nextAccountId: 'acct-c',
        nextAccountLabel: 'C'
      }),
    undefined
  ]
])(
  'restarts nothing when the pane was %s while its host was asked',
  async (_, change, dismissed) => {
    let answer = (): void => {}
    hostAnswer = new Promise((resolve) => (answer = resolve))
    queueAsIdle(1)
    const { restarted, unmount } = mountPane(PANES[0])
    act(() => void change())
    await act(async () => answer())
    expect(restarted).toEqual([])
    expect(notice('pty-1')?.dismissed).toBe(dismissed)

    // The background executor asks for itself, and gives up on the same change.
    unmount()
    useAppStore.setState({
      codexRestartNoticeByPtyId: {
        'pty-1': {
          previousAccountLabel: 'A',
          nextAccountLabel: 'B',
          previousAccountId: 'acct-a',
          nextAccountId: 'acct-b',
          laneKey: 'host'
        }
      }
    })
    hostAnswer = new Promise((resolve) => (answer = resolve))
    queueAsIdle(1)
    const sweep = sweepUnclaimedCodexPaneRestarts()
    change()
    answer()
    await sweep
    expect(spawn).not.toHaveBeenCalled()
    expect(notice('pty-1')?.dismissed).toBe(dismissed)
  }
)

it('leaves the pane to the background executor when its tab closed while its host was asked', async () => {
  let answer = (): void => {}
  hostAnswer = new Promise((resolve) => (answer = resolve))
  spawn.mockResolvedValue({ id: 'new-1' })
  queueAsIdle(1)
  const { restarted, unmount } = mountPane(PANES[0])
  unmount()
  const sweep = sweepUnclaimedCodexPaneRestarts()
  const overlapping = sweepUnclaimedCodexPaneRestarts()
  await act(async () => answer())
  await Promise.all([sweep, overlapping])

  expect(restarted).toEqual([])
  expect(spawn).toHaveBeenCalledTimes(1)
  expect(notice('pty-1')).toBeUndefined()
})
