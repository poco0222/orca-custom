// @vitest-environment happy-dom
import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type {
  TerminalLayoutSnapshot,
  TerminalPaneLayoutNode
} from '../../../../../../shared/workspace-layout/terminal-tab-types'

// happy-dom has no canvas, so xterm cannot open; give each pane the focusable input xterm would.
vi.mock('@/lib/pane-manager/pane-lifecycle', async (importOriginal) => {
  const actual: object = await importOriginal()
  return {
    ...actual,
    openTerminal: (pane: { container: HTMLElement; terminal: { focus: () => void } }) => {
      const input = pane.container.appendChild(document.createElement('textarea'))
      pane.terminal.focus = () => input.focus()
    }
  }
})

const rpc = vi.hoisted(() =>
  vi.fn(async (_target: unknown, _method: string, _params: { newLeafId: string }) => ({}))
)
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: rpc }))
vi.mock('@/lib/workspace/ownership/resolve-owner', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runtimeEnvironmentIdUnlessTwin: () => 'env'
}))
vi.mock('@/runtime/workspace-layout/server/server-layout-apply-routes', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  serverLayoutApplyRoute: () => ({ environmentId: 'env', serverTabId: () => 'host-tab' })
}))

const { PaneManager } = await import('@/lib/pane-manager/pane-manager')
const { useHostTerminalLayoutReconciliation } =
  await import('./use-host-terminal-layout-reconciliation')
const { splitServerPane } = await import('../split/terminal-pane-split-in-main')

const TAB = 'tab-1'
const LEAF_A = '11111111-1111-4111-8111-111111111111'
const LEAF_B = '22222222-2222-4222-8222-222222222222'
const ONLY_A: TerminalPaneLayoutNode = { type: 'leaf', leafId: LEAF_A }
const aBeside = (leafId: string): TerminalPaneLayoutNode => ({
  type: 'split',
  direction: 'vertical',
  first: ONLY_A,
  second: { type: 'leaf', leafId }
})
const A_BESIDE_B = aBeside(LEAF_B)

let manager: InstanceType<typeof PaneManager>
let composer: HTMLTextAreaElement
let focusedLeaves: (string | null)[]

const recordFocus = (event: FocusEvent): void => {
  const pane = event.target instanceof Element ? event.target.closest('[data-leaf-id]') : null
  focusedLeaves.push(pane?.getAttribute('data-leaf-id') ?? null)
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  manager = new PaneManager(document.body.appendChild(document.createElement('div')), {
    linkOpenHint: () => ''
  })
  manager.createInitialPane({ leafId: LEAF_A, focus: false }).terminal.focus()
  composer = document.body.appendChild(document.createElement('textarea'))
  focusedLeaves = []
  document.addEventListener('focusin', recordFocus)
})

afterEach(() => {
  document.removeEventListener('focusin', recordFocus)
  manager.destroy()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

function hostLayout(root: TerminalPaneLayoutNode, activeLeafId: string): TerminalLayoutSnapshot {
  return {
    root,
    activeLeafId,
    expandedLeafId: null,
    ptyIdsByLeafId: { [LEAF_A]: 'remote:env@@a', [LEAF_B]: 'remote:env@@b' }
  }
}

/** The tab as the paired host last published it, then each layout it publishes next. */
function openPairedTab(first: TerminalLayoutSnapshot): (next: TerminalLayoutSnapshot) => void {
  const refs = {
    tabId: TAB,
    executeClosePane: (paneId: number) => manager.closePane(paneId),
    hostRetiredLeafIdsRef: { current: new Set<string>() },
    hostLayoutLeafIdsRef: { current: new Set<string>() },
    isActive: true,
    managerRef: { current: manager },
    terminalManager: manager,
    // The host's close has already ended the second pane's terminal.
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the hook only reads getPtyId.
    paneTransportsRef: { current: new Map([[2, { getPtyId: () => null }]]) } as never,
    persistLayoutSnapshot: () => {},
    ptyRecoveryStatesByPaneId: {}
  }
  const { rerender } = renderHook(
    (restoredLayout: TerminalLayoutSnapshot) =>
      useHostTerminalLayoutReconciliation({
        ...refs,
        paneCount: manager.getPanes().length,
        restoredLayout
      }),
    { initialProps: first }
  )
  return rerender
}

const typingInLeaf = (): string | null | undefined =>
  document.activeElement?.closest('[data-leaf-id]')?.getAttribute('data-leaf-id')

it("keeps the user's pane and keyboard when the paired host adds a pane they did not ask for", () => {
  const publish = openPairedTab(hostLayout(ONLY_A, LEAF_A))

  publish(hostLayout(A_BESIDE_B, LEAF_A))

  expect(manager.getPanes().map((pane) => pane.leafId)).toEqual([LEAF_A, LEAF_B])
  expect(manager.getActivePane()?.leafId).toBe(LEAF_A)
  expect(typingInLeaf()).toBe(LEAF_A)
  expect(focusedLeaves).not.toContain(LEAF_B)
})

it('leaves an input outside the panes focused when the paired host adds a pane', () => {
  const publish = openPairedTab(hostLayout(ONLY_A, LEAF_A))
  composer.focus()
  focusedLeaves = []

  publish(hostLayout(A_BESIDE_B, LEAF_A))

  expect(manager.getPanes()).toHaveLength(2)
  expect(document.activeElement).toBe(composer)
  expect(focusedLeaves).toEqual([])
})

it("moves the keyboard to the new pane when the layout answers the user's own split", () => {
  const publish = openPairedTab(hostLayout(ONLY_A, LEAF_A))

  publish(hostLayout(A_BESIDE_B, LEAF_B))

  expect(manager.getActivePane()?.leafId).toBe(LEAF_B)
  expect(typingInLeaf()).toBe(LEAF_B)
})

it('gives the keyboard back to the remaining pane when the host closes the one beside it', () => {
  const publish = openPairedTab(hostLayout(ONLY_A, LEAF_A))
  publish(hostLayout(A_BESIDE_B, LEAF_A))

  publish(hostLayout(ONLY_A, LEAF_A))

  expect(manager.getPanes().map((pane) => pane.leafId)).toEqual([LEAF_A])
  expect(typingInLeaf()).toBe(LEAF_A)
})

/** The user splits a pane whose terminal handle has not reached this window; returns the new leaf. */
function splitUnboundPane(tabId: string): string {
  rpc.mockClear()
  const sent = splitServerPane({
    worktreeId: 'repo-1::/workspace',
    tabId,
    sourceLeafId: LEAF_A,
    direction: 'vertical',
    cwd: '/workspace'
  })
  expect(sent).toBe(true)
  return rpc.mock.lastCall![2].newLeafId
}

function layoutWithNewLeaf(newLeafId: string): TerminalLayoutSnapshot {
  return {
    ...hostLayout(aBeside(newLeafId), LEAF_A),
    ptyIdsByLeafId: { [LEAF_A]: 'remote:env@@a', [newLeafId]: 'remote:env@@new' }
  }
}

it("gives the keyboard to the user's own split of a pane with no terminal handle yet", () => {
  const publish = openPairedTab(hostLayout(ONLY_A, LEAF_A))
  const newLeafId = splitUnboundPane(TAB)

  publish(layoutWithNewLeaf(newLeafId))

  expect(manager.getActivePane()?.leafId).toBe(newLeafId)
  expect(typingInLeaf()).toBe(newLeafId)
})

it("does not take another tab's split as the user's own split here", () => {
  const publish = openPairedTab(hostLayout(ONLY_A, LEAF_A))
  const newLeafId = splitUnboundPane('tab-2')

  publish(layoutWithNewLeaf(newLeafId))

  expect(manager.getActivePane()?.leafId).toBe(LEAF_A)
  expect(typingInLeaf()).toBe(LEAF_A)
  expect(focusedLeaves).not.toContain(newLeafId)
})
