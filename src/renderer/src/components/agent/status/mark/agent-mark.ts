import {
  hasUnsettledOrchestrationDispatch,
  type AgentStatusEntry
} from '../../../../../../shared/agent-status/contracts/agent-status-types'
import {
  isAgentChildWork,
  isLiveChildWork
} from '../../../../../../shared/agent-status/child-work/agent-status-child-work-liveness'
import type { AgentDotState } from '../../../../../../shared/agent-dot-state'
import {
  sessionWorkerAsksCoordinator,
  type OrchestrationSessionWorker
} from '../../../../../../shared/orchestration-session-workers'

/** The one family of status marks an agent's logo wears, wherever it stands. */
export type AgentMarkKind =
  | 'running'
  | 'command'
  | 'question'
  | 'failed'
  | 'stopped'
  | 'idle'
  | 'done'

type MarkedEntry = Pick<AgentStatusEntry, 'children' | 'orchestration' | 'sessionBoundary'>
type MarkedWorker = Pick<
  OrchestrationSessionWorker,
  'state' | 'activity' | 'pendingQuestion' | 'backgroundWait'
>

/** How many commands an agent left running, whatever watches beside them; none while an agent of its own still works. */
export function commandsLeftRunning(children: AgentStatusEntry['children']): number {
  const live =
    children?.filter((child) => child.membership === 'live' && isLiveChildWork(child)) ?? []
  return live.some(isAgentChildWork) ? 0 : live.filter(({ kind }) => kind === 'command').length
}

/** Monitors, workflows and work of no known kind read as the agent's own work. */
function leftoverMark(commands: number): AgentMarkKind {
  return commands > 0 ? 'command' : 'running'
}

/** Its open question or approval waits on its coordinator. */
function asksCoordinator(entry: MarkedEntry | undefined): boolean {
  const categories = entry?.orchestration?.attention?.categories
  return categories?.some((category) => category === 'input' || category === 'approval') ?? false
}

function finishedMark(entry: MarkedEntry | undefined): AgentMarkKind {
  const dispatch = entry?.orchestration
  if (dispatch?.dispatchStatus === 'failed' || dispatch?.dispatchStatus === 'circuit_broken') {
    return 'failed'
  }
  // An opened chat has finished nothing yet, and a worker's turn can end with its task still open.
  const taskOpen =
    dispatch?.dispatchStatus !== undefined && hasUnsettledOrchestrationDispatch(dispatch)
  return entry?.sessionBoundary === true || taskOpen ? 'idle' : 'done'
}

/** The mark for a session's state; null keeps the caller's own sign for a state nobody can vouch for. */
export function agentMarkFor(state: AgentDotState, entry?: MarkedEntry): AgentMarkKind | null {
  switch (state) {
    case 'waiting':
    case 'blocked':
    case 'permission':
      return 'question'
    case 'failed':
      return 'failed'
    case 'interrupted':
      return 'stopped'
    case 'unverifiable':
    case 'unconfirmed':
      return null
    case 'working':
      return asksCoordinator(entry) ? 'question' : 'running'
    case 'monitoring':
      return asksCoordinator(entry)
        ? 'question'
        : leftoverMark(commandsLeftRunning(entry?.children))
    case 'idle':
      return asksCoordinator(entry) ? 'question' : 'idle'
    case 'done':
      return asksCoordinator(entry) ? 'question' : finishedMark(entry)
  }
}

/** The mark for a worker's own record; null while its host reports nothing about it. `leftCommands` comes from its
 *  status row: the record's wait names monitors and workflows among its commands. */
export function sessionWorkerMark(
  worker: MarkedWorker,
  leftCommands: number
): AgentMarkKind | null {
  switch (worker.state) {
    case 'completed':
      return 'done'
    case 'failed':
      return 'failed'
    case 'stopped':
      return 'stopped'
    case 'unverifiable':
      return null
    case 'working':
      break
  }
  if (sessionWorkerAsksCoordinator(worker)) {
    return 'question'
  }
  if (worker.backgroundWait) {
    return leftoverMark(leftCommands)
  }
  switch (worker.activity) {
    case 'working':
      return 'running'
    case 'blocked':
    case 'waiting':
      return 'question'
    case 'done':
      return 'idle'
    case 'unknown':
    case undefined:
      return null
  }
}

/** What a chat row says of its sender; an open ask waits on the coordinator, not on the reader. */
export type SenderMark = { mark: AgentMarkKind | null; asksCoordinator?: boolean }

/** A worker sender's state from its record, else from its live dot, whose ended turn says nothing of its task. */
export function workerSenderMark(
  worker: MarkedWorker | undefined,
  dot: AgentDotState | undefined,
  leftCommands: number
): SenderMark {
  if (worker) {
    const mark = sessionWorkerMark(worker, leftCommands)
    // The record says only that it rests, not that its turn was stopped or failed.
    const cutShort = mark === 'idle' && (dot === 'interrupted' || dot === 'failed')
    return {
      mark: cutShort ? agentMarkFor(dot) : mark,
      asksCoordinator: sessionWorkerAsksCoordinator(worker)
    }
  }
  if (dot === undefined || dot === 'done') {
    return { mark: dot ? 'idle' : null }
  }
  return { mark: dot === 'monitoring' ? leftoverMark(leftCommands) : agentMarkFor(dot) }
}

/** A coordinator's state as the tree and its tab draw it; without its status row only work is certain. */
export function coordinatorSenderMark(
  dot: AgentDotState | undefined,
  entry: MarkedEntry | undefined
): AgentMarkKind | null {
  return dot && (entry || dot === 'working') ? agentMarkFor(dot, entry) : null
}

// What waits on someone, then a failure, then work, then rest.
const PRIORITY: readonly AgentMarkKind[] = [
  'question',
  'failed',
  'running',
  'command',
  'stopped',
  'idle',
  'done'
]

/** The one mark that speaks for several. */
export function leadingAgentMark(marks: Iterable<AgentMarkKind | null>): AgentMarkKind | null {
  const present = new Set(marks)
  return PRIORITY.find((kind) => present.has(kind)) ?? null
}
