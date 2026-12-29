// @vitest-environment happy-dom
import { useState } from 'react'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { getDefaultSettings } from '../../../../../../shared/orca-profiles/constants'
import type { LayoutApplyHandlers } from '@/runtime/workspace-layout/commands/layout-apply-send'
import type { TerminalPaneBindingController } from '../ownership/use-terminal-pane-layout-bindings'
import type { TerminalPaneClosePrompt } from './terminal-pane-close-requests'

type Verdict = 'live' | 'exited'

const probes = vi.hoisted(() => new Map<string, (verdict: 'live' | 'exited') => void>())
const main = vi.hoisted(() => {
  const sent: { leafId: string; answer: unknown }[] = []
  return { owns: false, sent }
})

// happy-dom has no canvas, so xterm cannot open.
vi.mock('@/lib/pane-manager/pane-lifecycle', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  openTerminal: () => {}
}))
vi.mock('../../../terminal/tab-lifecycle/pty-running-work-probe', () => ({
  probePtyRunningWork: ([ptyId]: string[]) =>
    new Promise((resolve) => {
      probes.set(ptyId!, (verdict) => resolve([{ ptyId, verdict, timedOut: false, remote: false }]))
    })
}))
vi.mock('@/runtime/workspace-layout/commands/layout-owner-command', () => ({
  sendLayoutCommandToOwner: (_worktreeId: string, command: { leafId: string }, answer: unknown) => {
    if (main.owns) {
      main.sent.push({ leafId: command.leafId, answer })
    }
    return main.owns
  }
}))

const { PaneManager } = await import('@/lib/pane-manager/pane-manager')
const { useTerminalPaneCloseActions } = await import('./use-terminal-pane-close-actions')

const TAB = 'tab-1'
const WORKTREE = 'repo-1::/workspace'
const LEAVES = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333'
]

let manager: InstanceType<typeof PaneManager>
let transports: Map<number, { getPtyId: () => string | null }>
let closeTab: ReturnType<typeof vi.fn>
let updateSettings: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  probes.clear()
  main.owns = false
  main.sent.length = 0
  closeTab = vi.fn()
  updateSettings = vi.fn()
})

afterEach(() => {
  manager.destroy()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** A tab split into `count` panes, pane N bound to `pty-N`. */
function openSplitTab(count: number) {
  manager = new PaneManager(document.body.appendChild(document.createElement('div')), {
    linkOpenHint: () => ''
  })
  manager.createInitialPane({ leafId: LEAVES[0], focus: false })
  for (const leafId of LEAVES.slice(1, count)) {
    manager.splitPane(1, 'vertical', { leafId })
  }
  transports = new Map()
  for (const { id } of manager.getPanes()) {
    transports.set(id, { getPtyId: () => `pty-${id}` })
  }
  useAppStore.setState({
    settings: getDefaultSettings('/home/user'),
    tabsByWorktree: {
      [WORKTREE]: [
        {
          id: TAB,
          worktreeId: WORKTREE,
          ptyId: null,
          title: TAB,
          customTitle: null,
          color: null,
          sortOrder: 0,
          createdAt: 0
        }
      ]
    },
    terminalLayoutsByTabId: {
      [TAB]: {
        root: null,
        activeLeafId: null,
        expandedLeafId: null,
        ptyIdsByLeafId: Object.fromEntries(
          manager.getPanes().map((pane) => [pane.leafId, `pty-${pane.id}`])
        )
      }
    }
  })
  const refs = {
    tabId: TAB,
    worktreeId: WORKTREE,
    managerRef: { current: manager },
    paneTransportsRef: { current: transports },
    onCloseTab: closeTab,
    updateSettings,
    clearSessionRestoredBannerForPane: () => {},
    setTerminalErrorsByPaneId: () => {},
    syncPanePtyLayoutBinding: () => {},
    syncPanePtyLayoutBindingForLeaf: () => {}
  }
  return renderHook(() => {
    const [pendingCloseConfirmation, setPendingCloseConfirmation] =
      useState<TerminalPaneClosePrompt | null>(null)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: supplies every controller field the close hook reads.
    const controller = {
      ...refs,
      pendingCloseConfirmation,
      setPendingCloseConfirmation
    } as unknown as TerminalPaneBindingController
    return { ...useTerminalPaneCloseActions(controller), prompt: pendingCloseConfirmation }
  })
}

const openPaneIds = (): number[] => manager.getPanes().map((pane) => pane.id)
const answerProbe = (paneId: number, verdict: Verdict): Promise<void> =>
  act(async () => probes.get(`pty-${paneId}`)!(verdict))
/** Long enough after the last answer that a click is a new decision. */
const wait = (): Promise<void> =>
  act(async () => {
    vi.advanceTimersByTime(500)
  })

function answerMain(index: number, code: 'last_pane'): void {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the mock stores the handlers it was passed.
  const handlers = main.sent[index]!.answer as LayoutApplyHandlers
  act(() => handlers.refused?.(code))
}

it('never turns a shown split confirmation into closing the pane that is left', async () => {
  const { result } = openSplitTab(2)
  act(() => result.current.handleRequestClosePane(1))
  await answerProbe(1, 'live')
  expect(result.current.prompt?.paneId).toBe(1)

  act(() => manager.closePane(1))
  act(() => result.current.handleConfirmClose(false))

  expect(closeTab).not.toHaveBeenCalled()
  expect(openPaneIds()).toEqual([2])
})

it('keeps the tab when its other pane goes while a split confirmation is shown', async () => {
  const { result } = openSplitTab(2)
  act(() => result.current.handleRequestClosePane(1))
  await answerProbe(1, 'live')

  act(() => manager.closePane(2))
  act(() => result.current.handleConfirmClose(false))

  expect(closeTab).not.toHaveBeenCalled()
  expect(openPaneIds()).toEqual([1])
})

it('hands a pane that became the last before any prompt to the tab close', async () => {
  const { result } = openSplitTab(2)
  act(() => result.current.handleRequestClosePane(1))
  act(() => manager.closePane(2))
  await answerProbe(1, 'live')

  expect(result.current.prompt).toBeNull()
  expect(closeTab).toHaveBeenCalledExactlyOnceWith('user')
})

it('does nothing when the requested pane is gone before its probe answers', async () => {
  const { result } = openSplitTab(2)
  act(() => result.current.handleRequestClosePane(1))
  act(() => manager.closePane(1))
  await answerProbe(1, 'exited')
  act(() => result.current.handleRequestClosePane(1))

  expect(closeTab).not.toHaveBeenCalled()
  expect(openPaneIds()).toEqual([2])
})

it('spares a pane restarted under the same PTY id but still closes one whose PTY only ended', async () => {
  const { result } = openSplitTab(3)
  act(() => result.current.handleRequestClosePane(1))
  await answerProbe(1, 'live')
  transports.set(1, { getPtyId: () => 'pty-1' })
  act(() => result.current.handleConfirmClose(false))
  expect(openPaneIds()).toEqual([1, 2, 3])

  await wait()
  act(() => result.current.handleRequestClosePane(2))
  await answerProbe(2, 'live')
  transports.get(2)!.getPtyId = () => null
  act(() => result.current.handleConfirmClose(false))
  expect(openPaneIds()).toEqual([1, 3])
})

it('asks about busy panes one at a time in answer order, each answer closing only its own pane', async () => {
  const { result } = openSplitTab(3)
  act(() => {
    result.current.handleRequestClosePane(1)
    result.current.handleRequestClosePane(2)
    result.current.handleRequestClosePane(1)
  })
  await answerProbe(2, 'live')
  await answerProbe(1, 'live')
  expect(result.current.prompt?.paneId).toBe(2)

  const stale = result.current.handleConfirmClose
  act(() => {
    stale(false)
    stale(false)
  })
  act(() => result.current.handleConfirmClose(false))
  expect(openPaneIds()).toEqual([1, 3])
  expect(result.current.prompt?.paneId).toBe(1)

  await wait()
  act(() => result.current.handleCancelClose())
  expect(result.current.prompt).toBeNull()
  expect(openPaneIds()).toEqual([1, 3])
})

it('closes every idle pane asked for, even while a busy one waits for its answer', async () => {
  const { result } = openSplitTab(3)
  act(() => {
    result.current.handleRequestClosePane(1)
    result.current.handleRequestClosePane(2)
  })
  await answerProbe(1, 'live')
  await answerProbe(2, 'exited')

  expect(openPaneIds()).toEqual([1, 3])
  expect(result.current.prompt?.paneId).toBe(1)
})

it('hands the second busy pane to the tab close once confirming the first leaves it alone', async () => {
  main.owns = true
  const { result } = openSplitTab(2)
  act(() => {
    result.current.handleRequestClosePane(1)
    result.current.handleRequestClosePane(2)
  })
  await answerProbe(1, 'live')
  await answerProbe(2, 'live')
  act(() => result.current.handleConfirmClose(false))

  expect(main.sent.map((command) => command.leafId)).toEqual([LEAVES[0]])
  expect(result.current.prompt).toBeNull()
  // A double click on the first prompt must not reach the tab's own prompt.
  expect(closeTab).not.toHaveBeenCalled()
  await wait()
  expect(closeTab).toHaveBeenCalledExactlyOnceWith('user')
})

it("keeps the tab when main refuses a confirmed split close as the tab's last pane", async () => {
  main.owns = true
  const { result } = openSplitTab(2)
  act(() => result.current.handleRequestClosePane(1))
  await answerProbe(1, 'live')
  act(() => result.current.handleConfirmClose(false))
  act(() => manager.closePane(2))
  answerMain(0, 'last_pane')

  expect(closeTab).not.toHaveBeenCalled()
  expect(openPaneIds()).toEqual([1])
})

it('leaves the other pane alone when main refuses a pane this window already dropped', async () => {
  main.owns = true
  const { result } = openSplitTab(2)
  act(() => result.current.executeClosePane(1, 'user'))
  act(() => manager.closePane(1))
  answerMain(0, 'last_pane')

  expect(closeTab).not.toHaveBeenCalled()
  expect(openPaneIds()).toEqual([2])
})

it('opting out closes the busy panes still waiting to be asked about', async () => {
  const { result } = openSplitTab(3)
  act(() => {
    result.current.handleRequestClosePane(1)
    result.current.handleRequestClosePane(2)
  })
  await answerProbe(1, 'live')
  await answerProbe(2, 'live')
  act(() => result.current.handleConfirmClose(true))

  expect(updateSettings).toHaveBeenCalledOnce()
  expect(openPaneIds()).toEqual([3])
  expect(result.current.prompt).toBeNull()
})

it('drops a request whose tab unmounted before its probe answered', async () => {
  const { result, unmount } = openSplitTab(3)
  act(() => result.current.handleRequestClosePane(1))
  unmount()
  await answerProbe(1, 'exited')

  expect(openPaneIds()).toEqual([1, 2, 3])
})
