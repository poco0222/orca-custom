// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { useAppStore } from '@/store'
import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import type { AgentStatusEntry } from '../../../../../shared/agent-status/contracts/agent-status-types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { chatPaneKey } from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import { makeWorktree } from '../../worktree-jump/worktree-jump-palette-test-fixtures'
import {
  clearWorktreeAgentExpansionStateForTests,
  useWorktreeAgentExpansionState
} from '../workspace-card/activity/worktree-card-agents-expansion-state'
import {
  forgetHandledDispatchesForTests,
  watchDispatchedBranches
} from './open-dispatched-branches'

const OPENED = 1_000_000
const id = (n: number): string => `${String(n).repeat(8)}-1111-4111-8111-111111111111`
const [LEAD, WORKER, NESTED, OTHER, OTHER_WORKER] = [1, 2, 3, 4, 5].map((n) => chatPaneKey(id(n)))
const numberOf = new Map([LEAD, WORKER, NESTED, OTHER, OTHER_WORKER].map((key, i) => [key, i + 1]))

function entry(paneKey: string, over: Partial<AgentStatusEntry> = {}): AgentStatusEntry {
  return {
    paneKey,
    worktreeId: 'w1',
    agentType: 'codex',
    state: 'working',
    structuredHostOwned: true,
    prompt: paneKey,
    updatedAt: OPENED,
    stateStartedAt: OPENED - 500,
    stateHistory: [],
    ...over
  }
}
const dispatched = (
  paneKey: string,
  parentPaneKey: string,
  dispatchId: string,
  over: Partial<AgentStatusEntry> = {}
): AgentStatusEntry =>
  entry(paneKey, { ...over, orchestration: { taskId: 't', dispatchId, parentPaneKey } })

function put(...entries: AgentStatusEntry[]): void {
  act(() =>
    useAppStore.setState((s) => ({
      agentStatusByPaneKey: s.agentStatusByPaneKey.replace(entries.map((e) => [e.paneKey, e])),
      agentStatusEpoch: s.agentStatusEpoch + 1
    }))
  )
}
/** The whole context a host lists; a row that already carries it does not change when the list arrives. */
const fullContext = (dispatchId: string): NonNullable<AgentStatusEntry['orchestration']> => ({
  taskId: 't',
  dispatchId,
  dispatchStatus: 'dispatched',
  parentPaneKey: LEAD
})
const reported = (paneKey: string, dispatchId: string): AgentStatusEntry =>
  entry(paneKey, { orchestration: fullContext(dispatchId) })

/** What a host lists as each session's current dispatch, applied as its reply is. */
function list(contexts: Record<string, string>, hostId: ExecutionHostId = 'local'): void {
  act(() =>
    useAppStore
      .getState()
      .setRuntimeAgentOrchestrationByPaneKey(
        Object.fromEntries(
          Object.entries(contexts).map(([key, dispatchId]) => [key, fullContext(dispatchId)])
        ),
        hostId
      )
  )
}
function start(entries: AgentStatusEntry[], hostId: ExecutionHostId = 'local'): void {
  useAppStore.setState({
    unifiedTabsByWorktree: {
      w1: [LEAD, WORKER, NESTED, OTHER, OTHER_WORKER].map((key, sortOrder) => ({
        id: `tab-${numberOf.get(key)}`,
        entityId: id(numberOf.get(key)!),
        contentType: 'agent-session',
        agentSessionAgent: 'codex',
        worktreeId: 'w1',
        groupId: 'g',
        executionHostId: hostId,
        label: key,
        customLabel: null,
        color: null,
        sortOrder,
        createdAt: 1
      }))
    },
    agentStatusByPaneKey: acceptedAgentStatuses(entries.map((e) => [e.paneKey, e]))
  })
  stop = watchDispatchedBranches(
    useAppStore.getState().agentStatusByPaneKey.projection,
    useAppStore.getState,
    OPENED
  )
}
const card = (host: ExecutionHostId = 'local') =>
  renderHook(() => useWorktreeAgentExpansionState('w1', host)).result
const open = (result: ReturnType<typeof card>): string[] => [
  ...result.current.expandedLineageParents
]

let stop = (): void => {}
beforeEach(() => useAppStore.setState(useAppStore.getInitialState(), true))
afterEach(() => {
  stop()
  forgetHandledDispatchesForTests()
  clearWorktreeAgentExpansionStateForTests()
})

it('opens once per dispatch: a hand fold survives updates and yields only to the next dispatch', () => {
  const tree = card()
  start([entry(LEAD), entry(OTHER), dispatched(OTHER_WORKER, OTHER, 'old')])
  expect(open(tree)).toEqual([])

  put(dispatched(WORKER, LEAD, 'd1', { stateStartedAt: OPENED + 1 }))
  expect(open(tree)).toEqual([LEAD])

  act(() => tree.current.toggleLineageParent(LEAD))
  put(dispatched(WORKER, LEAD, 'd1', { stateStartedAt: OPENED + 9, prompt: 'more' }))
  put(dispatched(WORKER, LEAD, 'd1', { state: 'waiting', stateStartedAt: OPENED + 10 }))
  stop()
  stop = watchDispatchedBranches(
    useAppStore.getState().agentStatusByPaneKey.projection,
    useAppStore.getState,
    OPENED
  )
  expect(open(tree)).toEqual([])

  put(dispatched(WORKER, LEAD, 'd2', { stateStartedAt: OPENED + 20 }))
  expect(open(tree)).toEqual([LEAD])
})

it('leaves restored and replayed work folded, and opens a follow-up when its own turn begins', () => {
  const tree = card()
  start([entry(LEAD), entry(WORKER, { state: 'done' })])
  put(dispatched(OTHER_WORKER, LEAD, 'replayed'))
  put(dispatched(NESTED, LEAD, 'seed', { restoredUnconfirmed: true, stateStartedAt: OPENED + 5 }))
  put(dispatched(OTHER_WORKER, LEAD, 'replayed', { stateStartedAt: OPENED + 6 }))
  expect(open(tree)).toEqual([])

  put(dispatched(WORKER, LEAD, 'follow-up', { state: 'done' }))
  expect(open(tree)).toEqual([])
  put(dispatched(WORKER, LEAD, 'follow-up', { stateStartedAt: OPENED + 7 }))
  expect(open(tree)).toEqual([LEAD])
})

it('opens a follow-up that joins a turn from before the window once, never the dispatch first listed', () => {
  const tree = card()
  start([entry(LEAD), entry(WORKER)])
  list({ [WORKER]: 'd1' })
  list({ [WORKER]: 'd1' })
  expect(open(tree)).toEqual([])

  // The row names the follow-up before the host's list does: undecided, not missed.
  put(dispatched(WORKER, LEAD, 'd2'))
  expect(open(tree)).toEqual([])
  list({ [WORKER]: 'd2' })
  expect(open(tree)).toEqual([LEAD])

  act(() => tree.current.toggleLineageParent(LEAD))
  list({})
  list({ [WORKER]: 'd2' })
  list({ [WORKER]: 'd1' })
  list({ [WORKER]: 'd2' })
  expect(open(tree)).toEqual([])
  list({ [WORKER]: 'd3' })
  expect(open(tree)).toEqual([LEAD])
})

it.each<ExecutionHostId>(['local', 'ssh:box'])(
  'remembers a dispatch listed on %s without changing its row, and opens the one listed next',
  (host) => {
    const tree = card(host)
    start([entry(LEAD), reported(WORKER, 'd1')], host)
    list({ [WORKER]: 'd1' }, host)
    expect(open(tree)).toEqual([])
    list({ [WORKER]: 'd2' }, host)
    expect(open(tree)).toEqual([LEAD])

    act(() => tree.current.toggleLineageParent(LEAD))
    list({}, host)
    list({ [WORKER]: 'd2' }, host)
    expect(open(tree)).toEqual([])
  }
)

it.each<ExecutionHostId>(['local', 'ssh:box'])(
  'opens a follow-up its row named first once %s lists it, though the row stays the same',
  (host) => {
    const tree = card(host)
    start([entry(LEAD), entry(WORKER)], host)
    list({ [WORKER]: 'd1' }, host)
    put(reported(WORKER, 'd2'))
    expect(open(tree)).toEqual([])
    list({ [WORKER]: 'd2' }, host)
    expect(open(tree)).toEqual([LEAD])
  }
)

it('holds a follow-up on a restored row until live status confirms it', () => {
  const tree = card()
  start([entry(LEAD), entry(WORKER, { restoredUnconfirmed: true })])
  list({ [WORKER]: 'd1' })
  list({ [WORKER]: 'd2' })
  expect(open(tree)).toEqual([])
  put(dispatched(WORKER, LEAD, 'd2'))
  expect(open(tree)).toEqual([LEAD])
})

it('opens every folded ancestor, and waits for a parent row that arrives later', () => {
  const tree = card()
  start([dispatched(WORKER, LEAD, 'old')])
  put(dispatched(NESTED, WORKER, 'd1', { stateStartedAt: OPENED + 1 }))
  put(entry(LEAD))
  put(dispatched(OTHER_WORKER, OTHER, 'd2', { stateStartedAt: OPENED + 2 }))
  expect(open(tree)).not.toContain(OTHER)
  put(entry(OTHER))
  expect(open(tree)).toEqual(expect.arrayContaining([WORKER, OTHER]))
  put(dispatched(NESTED, WORKER, 'd3', { stateStartedAt: OPENED + 3 }))
  expect(open(tree)).toEqual(expect.arrayContaining([LEAD, WORKER, OTHER]))
})

it('opens only the card of the host that runs the session', () => {
  const remote: ExecutionHostId = 'ssh:box'
  const here = card()
  const there = card(remote)
  const copy = makeWorktree('w1', 'w1', { repoId: 'r' })
  useAppStore.setState({ worktreesByRepo: { r: [copy, { ...copy, hostId: remote }] } })
  start([entry(LEAD)], remote)
  put(dispatched(WORKER, LEAD, 'd1', { stateStartedAt: OPENED + 1 }))
  expect(open(there)).toEqual([LEAD])
  expect(open(here)).toEqual([])

  // Another host listing the same pane is no earlier dispatch of this session.
  act(() => there.current.toggleLineageParent(LEAD))
  put(entry(NESTED))
  list({ [NESTED]: 'n1' })
  list({ [NESTED]: 'n2' }, remote)
  expect(open(there)).toEqual([])
  list({ [NESTED]: 'n3' }, remote)
  expect(open(there)).toEqual([LEAD])
  expect(open(here)).toEqual([])
})
