// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { useAppStore } from '@/store/index'
import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import type { AgentStatusEntry } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import type { RuntimeTerminalAttention } from '../../../../../shared/terminal/runtime/runtime-terminal-contracts'
import { makePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { useCodexRestartAction } from './use-codex-restart-action'

const PANES = [
  { ptyId: 'pty-1', tabId: 'tab-1', leafId: '11111111-1111-4111-8111-111111111111', wt: 'wt-a' },
  { ptyId: 'pty-2', tabId: 'tab-2', leafId: '22222222-2222-4222-8222-222222222222', wt: 'wt-b' }
]
const IDLE: RuntimeTerminalAttention = { shownRemotely: false, lastInputAt: 500 }

/** What each pane's host answers; a pane left out is one the host says nothing about. */
let attention: Record<string, RuntimeTerminalAttention> = {}
let holdHostAnswer: Promise<void> | null = null

function setStates(states: Partial<Record<string, AgentStatusEntry['state']>>): void {
  useAppStore.setState({
    agentStatusByPaneKey: acceptedAgentStatuses(
      PANES.flatMap(({ ptyId, tabId, leafId, wt }) => {
        const state = states[ptyId]
        const paneKey = makePaneKey(tabId, leafId)
        return state
          ? [
              [
                paneKey,
                {
                  state,
                  prompt: '',
                  updatedAt: 1000,
                  stateStartedAt: 900,
                  turnEndedAt: 1000,
                  agentType: 'codex',
                  paneKey,
                  tabId,
                  stateHistory: [],
                  providerSession: { key: 'session_id', id: `sess-${tabId}`, cwd: `/repo/${wt}` }
                }
              ] as const
            ]
          : []
      })
    )
  })
}

function renderAction() {
  const owner = { kind: 'local' as const }
  const selected = {
    id: 'acct-b',
    label: 'B',
    name: 'B',
    detail: null,
    active: true,
    runtimeTarget: { runtime: 'host' as const, wslDistro: null }
  }
  return renderHook(() => useCodexRestartAction({ owner, selected, blocked: false })).result
}

const without = <T,>(record: Record<string, T>, goneKey: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([key]) => key !== goneKey))

const queued = (): string[] => Object.keys(useAppStore.getState().pendingPaneAccountRestarts)

beforeEach(() => {
  attention = { 'pty-1': IDLE, 'pty-2': IDLE }
  holdHostAnswer = null
  Object.assign(window, {
    api: {
      pty: {
        getTerminalAttention: async (ids: string[]) => {
          await holdHostAnswer
          return Object.fromEntries(
            ids.flatMap((id) => (attention[id] ? [[id, attention[id]]] : []))
          )
        }
      }
    }
  })
  useAppStore.setState(useAppStore.getInitialState(), true)
  const repo = { id: 'repo-1', name: 'repo-1', path: '/repo' }
  const worktrees = PANES.map(({ wt }) => ({ id: wt, repoId: 'repo-1', path: `/repo/${wt}` }))
  useAppStore.setState({
    settings: getDefaultSettings('/tmp'),
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test fixture supplies only repo fields read by restart startup helpers.
    repos: [repo as never],
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test fixture supplies only worktree fields read by restart startup helpers.
    worktreesByRepo: { 'repo-1': worktrees as never },
    tabsByWorktree: Object.fromEntries(
      PANES.map(({ ptyId, tabId, wt }) => [
        wt,
        [
          {
            id: tabId,
            worktreeId: wt,
            title: tabId,
            customTitle: null,
            color: null,
            sortOrder: 0,
            createdAt: 1,
            ptyId
          }
        ]
      ])
    ),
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
    )
  })
  setStates({ 'pty-1': 'done', 'pty-2': 'done' })
})
afterEach(() => {
  cleanup()
})

it.each([
  [
    'notice',
    () =>
      useAppStore.setState(({ codexRestartNoticeByPtyId }) => ({
        codexRestartNoticeByPtyId: without(codexRestartNoticeByPtyId, 'pty-2')
      }))
  ],
  [
    'workspace tab',
    () =>
      useAppStore.setState(({ tabsByWorktree }) => ({
        tabsByWorktree: without(tabsByWorktree, 'wt-b')
      }))
  ],
  [
    'terminal binding',
    () =>
      useAppStore.setState(({ ptyIdsByTabId }) => ({
        ptyIdsByTabId: without(ptyIdsByTabId, 'tab-2')
      }))
  ]
])('counts one session fewer as soon as its %s is gone', (_, remove) => {
  const action = renderAction()
  expect(action.current).toMatchObject({ sessionCount: 2, worktreeCount: 2 })

  act(remove)
  expect(action.current).toMatchObject({ sessionCount: 1, worktreeCount: 1 })
})

it('restarts idle sessions across workspaces unasked, and takes focus for none of them', async () => {
  const action = renderAction()
  await act(() => action.current.requestRestart())

  expect(action.current.snapshot).toBeNull()
  expect(queued()).toEqual(['pty-1', 'pty-2'])
  const notices = useAppStore.getState().codexRestartNoticeByPtyId
  expect(notices['pty-1']?.restartConsent?.focusOnRestart).toBe(false)
  expect(notices['pty-2']?.restartConsent?.focusOnRestart).toBe(false)
})

it.each([
  ['working here', () => setStates({ 'pty-1': 'done', 'pty-2': 'working' })],
  [
    'shown on a phone',
    () => (attention = { 'pty-1': IDLE, 'pty-2': { ...IDLE, shownRemotely: true } })
  ],
  ['unverified by its host', () => (attention = { 'pty-1': IDLE })]
])('restarts nothing until asked about one session %s, nor after cancel', async (_, arrange) => {
  arrange()
  const action = renderAction()
  await act(() => action.current.requestRestart())
  expect(action.current.snapshot?.candidates.map((c) => c.ptyId)).toEqual(['pty-1', 'pty-2'])
  expect(queued()).toEqual([])

  act(() => action.current.cancelConfirmation())
  expect(action.current.snapshot).toBeNull()
  expect(queued()).toEqual([])
})

it('drops a check the menu closed on, even once its host answers', async () => {
  let answer = (): void => {}
  holdHostAnswer = new Promise((resolve) => (answer = resolve))
  const action = renderAction()
  let request = Promise.resolve()
  act(() => void (request = action.current.requestRestart()))
  expect(action.current.checking).toBe(true)
  act(() => action.current.cancelCheck())
  await act(async () => {
    answer()
    await request
  })

  expect(action.current.checking).toBe(false)
  expect(action.current.snapshot).toBeNull()
  expect(queued()).toEqual([])
})

it('asks again when an idle session turned unknown to its host before the answer', async () => {
  setStates({ 'pty-1': 'done', 'pty-2': 'working' })
  const action = renderAction()
  await act(() => action.current.requestRestart())
  // The question outlives its menu.
  act(() => action.current.cancelCheck())

  attention = {}
  await act(() => action.current.confirmRestart())
  expect(action.current.snapshot?.uncertainCount).toBe(1)
  expect(queued()).toEqual([])

  await act(() => action.current.confirmRestart())
  expect(action.current.snapshot).toBeNull()
  expect(queued()).toEqual(['pty-1', 'pty-2'])
})
