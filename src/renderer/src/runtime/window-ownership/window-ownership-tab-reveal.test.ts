// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorktreeEventRuntime } from '@/hooks/ipc-events/workspace-catalog/worktree-event-runtime'
import { useAppStore } from '@/store/index'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import type { Tab, TabContentType } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import {
  createRoutedActivationHandler,
  selectRevealedTabInWorktree
} from './window-ownership-tab-reveal'

const focused = vi.hoisted((): string[] => [])
const rpc = vi.hoisted(() => vi.fn<(...args: unknown[]) => Promise<unknown>>())
const opened = vi.hoisted((): { worktreeId: string; startup?: unknown }[] => [])

vi.mock('@/components/terminal-pane/input/focus/focus-terminal-tab-surface', () => ({
  focusTerminalTabSurface: (tabId: string) => focused.push(tabId)
}))
vi.mock('@/components/native-chat/composer/focus/native-chat-composer-focus-intent', () => ({
  requestNativeChatComposerFocus: (tabId: string) => focused.push(tabId)
}))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({
  callRuntimeRpc: (...args: unknown[]) => rpc(...args)
}))
vi.mock('@/lib/workspace/activation/worktree-activation', () => {
  const open = (worktreeId: string, opts?: { startup?: unknown }) => {
    opened.push({ worktreeId, ...(opts?.startup ? { startup: opts.startup } : {}) })
    useAppStore.setState({ activeWorktreeId: worktreeId, activeView: 'terminal' })
  }
  return { activateAndRevealWorktree: open, activateAndRevealWorkspace: open }
})

const REPO = 'repo'
const HOME = `${REPO}::/home`
const FIRST = `${REPO}::/first`
const SECOND = `${REPO}::/second`
const FOLDER = 'folder:11111111-2222-4333-8444-555555555555'
const errors = vi.spyOn(console, 'error')

function publishTab(worktreeId: string, id: string, contentType: TabContentType = 'terminal') {
  const tab: Tab = {
    id,
    entityId: `${id}-entity`,
    groupId: `${worktreeId}-group`,
    worktreeId,
    contentType,
    label: id,
    customLabel: null,
    color: null,
    sortOrder: 0,
    createdAt: 1
  }
  useAppStore.setState((state) => {
    const tabs = [...(state.unifiedTabsByWorktree[worktreeId] ?? []), tab]
    return {
      unifiedTabsByWorktree: { ...state.unifiedTabsByWorktree, [worktreeId]: tabs },
      groupsByWorktree: {
        ...state.groupsByWorktree,
        [worktreeId]: [
          {
            id: tab.groupId,
            worktreeId,
            activeTabId: state.groupsByWorktree[worktreeId]?.[0]?.activeTabId ?? null,
            tabOrder: tabs.map((entry) => entry.id)
          }
        ]
      }
    }
  })
}

const shownTab = (worktreeId: string) =>
  useAppStore.getState().groupsByWorktree[worktreeId]?.[0]?.activeTabId ?? null
const unrelatedUpdate = () =>
  useAppStore.setState((state) => ({ rightSidebarOpen: !state.rightSidebarOpen }))

/** The real handler and event runtime, with each repo refresh held until the test answers it. */
function routing() {
  const refreshes: (() => void)[] = []
  useAppStore.setState({
    fetchWorktrees: vi.fn().mockImplementation(async () => {
      await new Promise<void>((resolve) => refreshes.push(resolve))
      return true
    })
  })
  const activate = createRoutedActivationHandler(
    createWorktreeEventRuntime([], () => false).activateNotifiedWorktree
  )
  return {
    activate,
    finishRefresh: async (index: number) => {
      refreshes[index]()
      await vi.advanceTimersByTimeAsync(0)
    }
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  rpc.mockReset().mockResolvedValue({})
  errors.mockReset().mockImplementation(() => {})
  focused.length = 0
  opened.length = 0
  useAppStore.setState(useAppStore.getInitialState(), true)
  useAppStore.setState({
    workspaceSessionReady: true,
    activeWorktreeId: HOME,
    activeView: 'terminal',
    getKnownWorktreeById: (id) => makeWorktree({ id, repoId: REPO })
  })
})

afterEach(() => {
  // Ends a reveal still waiting for its tab.
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
})

describe('a tab that arrives after its reveal', () => {
  it.each(['terminal', 'agent-session'] as const)('activates a late %s tab once', (contentType) => {
    expect(selectRevealedTabInWorktree(HOME, 'late')).toBe(false)
    unrelatedUpdate()
    publishTab(HOME, 'other')
    expect(focused).toEqual([])

    publishTab(HOME, 'late', contentType)
    unrelatedUpdate()

    expect(shownTab(HOME)).toBe('late')
    expect(focused).toEqual([contentType === 'terminal' ? 'late-entity' : 'late'])
    expect(rpc.mock.calls.map(([, method]) => method)).toEqual(
      contentType === 'terminal' ? [] : ['session.tabs.activate']
    )
    expect(errors).not.toHaveBeenCalled()
  })

  it('is left alone once the wait timed out, moved to another workspace or was replaced', () => {
    selectRevealedTabInWorktree(HOME, 'timed-out')
    vi.advanceTimersByTime(5_000)
    publishTab(HOME, 'timed-out')

    selectRevealedTabInWorktree(HOME, 'left')
    useAppStore.setState({ activeWorktreeId: FIRST })
    useAppStore.setState({ activeWorktreeId: HOME })
    publishTab(HOME, 'left')

    selectRevealedTabInWorktree(HOME, 'replaced')
    selectRevealedTabInWorktree(HOME, 'latest')
    publishTab(HOME, 'replaced')
    expect(focused).toEqual([])

    publishTab(HOME, 'latest')
    expect(focused).toEqual(['latest-entity'])
  })
})

describe('a routed tab', () => {
  it('is activated once when it arrives during the refresh of the workspace already shown', async () => {
    const { activate, finishRefresh } = routing()
    activate({ repoId: REPO, worktreeId: HOME, tabId: 'chat' })
    publishTab(HOME, 'chat', 'agent-session')
    expect(shownTab(HOME)).toBe('chat')

    publishTab(HOME, 'picked-since')
    useAppStore.getState().activateTab('picked-since', { worktreeId: HOME })
    await finishRefresh(0)

    expect(shownTab(HOME)).toBe('picked-since')
    expect(focused).toEqual(['chat'])
    expect(rpc).toHaveBeenCalledOnce()
  })

  it('still arrives late in a folder workspace and after a refresh', async () => {
    const { activate, finishRefresh } = routing()
    activate({ worktreeId: FOLDER, tabId: 'in-folder' })
    publishTab(FOLDER, 'in-folder')

    activate({ repoId: REPO, worktreeId: FIRST, tabId: 'refreshed' })
    await finishRefresh(0)
    publishTab(FIRST, 'refreshed')

    expect(opened.map((entry) => entry.worktreeId)).toEqual([FOLDER, FIRST])
    expect(focused).toEqual(['in-folder-entity', 'refreshed-entity'])
  })

  it('keeps the newer request when the older refresh finishes last', async () => {
    const { activate, finishRefresh } = routing()
    publishTab(FIRST, 'older')
    activate({ repoId: REPO, worktreeId: FIRST, tabId: 'older' })
    activate({ repoId: REPO, worktreeId: SECOND, tabId: 'newer' })
    await finishRefresh(1)
    await finishRefresh(0)
    expect(useAppStore.getState().activeWorktreeId).toBe(SECOND)

    publishTab(SECOND, 'newer')
    expect(focused).toEqual(['newer-entity'])
  })

  it('drops an older wait as soon as a newer request arrives', async () => {
    const { activate, finishRefresh } = routing()
    activate({ repoId: REPO, worktreeId: HOME, tabId: 'older' })
    activate({ repoId: REPO, worktreeId: FIRST, tabId: 'newer' })
    publishTab(HOME, 'older')
    publishTab(FIRST, 'newer')
    await finishRefresh(0)
    await finishRefresh(1)

    expect(focused).toEqual(['newer-entity'])
  })

  it('yields to a newer request that kept the current workspace shown', async () => {
    const { activate, finishRefresh } = routing()
    publishTab(FIRST, 'older')
    activate({ repoId: REPO, worktreeId: FIRST, tabId: 'older' })
    activate({ repoId: REPO, worktreeId: HOME })
    await finishRefresh(1)
    await finishRefresh(0)

    expect(useAppStore.getState().activeWorktreeId).toBe(HOME)
    expect(focused).toEqual([])
  })

  it('does not pull the user back from a workspace opened during the refresh', async () => {
    const { activate, finishRefresh } = routing()
    publishTab(FIRST, 'wanted')
    activate({ repoId: REPO, worktreeId: FIRST, tabId: 'wanted' })
    useAppStore.setState({ activeWorktreeId: SECOND })
    await finishRefresh(0)

    expect(useAppStore.getState().activeWorktreeId).toBe(SECOND)
    expect(focused).toEqual([])
  })

  it('survives the selection restored while its window starts', async () => {
    useAppStore.setState({ workspaceSessionReady: false, activeWorktreeId: null })
    const { activate, finishRefresh } = routing()
    publishTab(FIRST, 'wanted')
    activate({ repoId: REPO, worktreeId: FIRST, tabId: 'wanted' })
    useAppStore.setState({ workspaceSessionReady: true, activeWorktreeId: HOME })
    await finishRefresh(0)

    expect(focused).toEqual(['wanted-entity'])
  })
})

it('runs a created workspace’s startup command even after a newer tab request', async () => {
  const { activate, finishRefresh } = routing()
  activate({ repoId: REPO, worktreeId: FIRST, startup: { command: 'run-me' } })
  activate({ repoId: REPO, worktreeId: SECOND, tabId: 'newer' })
  await finishRefresh(1)
  await finishRefresh(0)

  expect(opened).toContainEqual({ worktreeId: FIRST, startup: { command: 'run-me' } })
})
