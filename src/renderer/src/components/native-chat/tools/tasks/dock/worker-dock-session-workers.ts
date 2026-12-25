import { useMemo } from 'react'
import { useNowSnapshot } from '@/lib/window-activity/use-now'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { agentRowDisplayDotState } from '../../../../../../../shared/agent-row-dot-state'
import { WORKER_DOCK_FAILURE_MS } from '../../../../../../../shared/orchestration/dock/worker-dock'
import {
  sessionWorkerAsksCoordinator,
  type OrchestrationSessionWorker
} from '../../../../../../../shared/orchestration-session-workers'
import { commandsLeftRunning } from '@/components/agent/status/mark/agent-mark'
import { workerStatusPaneKey } from '@/components/agent/status/mark/use-worker-sender-mark'
import { useNativeChatWorkers } from '../../../native-chat-workers-context'
import type { WorkerDockRowFacts } from './worker-dock-card-order'
import type { WorkerDockRowView } from './WorkerDockRow'

/** Finished workers a chat still lists, for as long as the dock lists a failure. One agent handed several
 *  tasks is one row, its newest. */
export function finishedWorkers(
  workers: readonly OrchestrationSessionWorker[],
  now: number
): OrchestrationSessionWorker[] {
  const newest = new Map<string, OrchestrationSessionWorker>()
  for (const worker of workers) {
    const agent = worker.chatSessionId ?? worker.paneKey ?? worker.address ?? worker.dispatchId
    const known = newest.get(agent)
    if (!known || worker.startedAt > known.startedAt) {
      newest.set(agent, worker)
    }
  }
  return [...newest.values()].filter(
    ({ state, settledAt }) =>
      (state === 'completed' || state === 'stopped') &&
      settledAt !== null &&
      now - settledAt < WORKER_DOCK_FAILURE_MS
  )
}

const isFinished = ({ settledAt }: OrchestrationSessionWorker): boolean => settledAt !== null

export function useFinishedWorkers(): readonly OrchestrationSessionWorker[] {
  const workers = useNativeChatWorkers()
  const ids = useNowSnapshot(
    30_000,
    (now) =>
      finishedWorkers(workers, now)
        .map(({ dispatchId }) => dispatchId)
        .join('\n'),
    workers.some(isFinished)
  )
  return useMemo(() => {
    const listed = new Set(ids.split('\n'))
    return workers.filter(({ dispatchId }) => listed.has(dispatchId))
  }, [workers, ids])
}

function finishedRow(worker: OrchestrationSessionWorker, source: string): WorkerDockRowView {
  return {
    kind: 'worker',
    id: worker.dispatchId,
    dispatchId: worker.dispatchId,
    source,
    name: worker.title,
    title: worker.title,
    agent: worker.agent,
    model: null,
    state: 'idle',
    changedAt: worker.settledAt,
    startedAt: worker.startedAt,
    reason: null,
    settlement: null,
    resultId: null,
    stoppable: false,
    ownerActionsAvailable: true,
    retired: true,
    finished: worker.state === 'stopped' ? 'stopped' : 'done'
  }
}

type Identity = Pick<
  WorkerDockRowView,
  'id' | 'dispatchId' | 'state' | 'changedAt' | 'settlement' | 'ownerActionsAvailable'
> &
  WorkerDockRowFacts

type WorkerTurn = { cutShort?: 'stopped' | 'failed'; leftCommands: number }

/** How open workers' latest turns ended and what they left, read where the tree and the tabs read it. */
function useWorkerTurns(
  workers: readonly OrchestrationSessionWorker[]
): ReadonlyMap<string, WorkerTurn> {
  const told = useAppStoreFields(['agentStatusByPaneKey'], ({ agentStatusByPaneKey }) =>
    workers
      .flatMap((worker) => {
        const pane = worker.state === 'working' ? workerStatusPaneKey(worker) : null
        const entry = pane ? agentStatusByPaneKey.get(pane) : undefined
        return entry
          ? `${agentRowDisplayDotState({ state: entry.state, entry })} ${commandsLeftRunning(entry.children)} ${worker.dispatchId}`
          : []
      })
      .join('\n')
  )
  return useMemo(
    () =>
      new Map(
        told.split('\n').flatMap((line): [string, WorkerTurn][] => {
          const [shown, commands, dispatchId] = line.split(' ')
          const cutShort =
            shown === 'failed' ? 'failed' : shown === 'interrupted' ? 'stopped' : undefined
          return dispatchId ? [[dispatchId, { cutShort, leftCommands: Number(commands) }]] : []
        })
      ),
    [told]
  )
}

/** What a record adds to the dock's state for a live worker. */
export function workerFacts(
  state: WorkerDockRowView['state'],
  worker: OrchestrationSessionWorker | undefined,
  turn: WorkerTurn | undefined
): WorkerDockRowFacts | null {
  if (!worker || (state !== 'running' && state !== 'idle' && state !== 'coordinator')) {
    return null
  }
  if (sessionWorkerAsksCoordinator(worker)) {
    return { waitsOn: 'coordinator' }
  }
  if (state === 'coordinator') {
    return worker.activity === 'waiting' || worker.activity === 'blocked'
      ? { waitsOn: 'person' }
      : null
  }
  if (state === 'running') {
    return null
  }
  if (turn?.cutShort) {
    return { cutShort: turn.cutShort }
  }
  // The record's wait lists monitors and workflows as commands too; only the status row tells their kinds.
  return worker.backgroundWait ? { leftRunning: { commands: turn?.leftCommands ?? 0 } } : null
}

/** The dock's workers with what their records add: finished ones, whom one waits for, and how a resting one came to rest. */
export function useWorkerDockSessionWorkers(
  source: string,
  identities: readonly Identity[] | undefined,
  rows: ReadonlyMap<string, WorkerDockRowView>
): { identities: readonly Identity[]; rows: ReadonlyMap<string, WorkerDockRowView> } {
  const workers = useNativeChatWorkers()
  const finished = useFinishedWorkers()
  const turns = useWorkerTurns(workers)
  return useMemo(() => {
    const records = new Map(workers.map((worker) => [worker.dispatchId, worker]))
    const withFacts = <Row extends Identity>(row: Row): Row => {
      const { dispatchId, state } = row
      const facts = workerFacts(state, records.get(dispatchId), turns.get(dispatchId))
      return facts ? { ...row, ...facts } : row
    }
    const listed = new Set(identities?.map(({ dispatchId }) => dispatchId))
    const ended = finished
      .filter(({ dispatchId }) => !listed.has(dispatchId))
      .map((worker) => finishedRow(worker, source))
    return {
      identities: [...(identities ?? []).map(withFacts), ...ended],
      rows: new Map([
        ...[...rows].map(([id, row]) => [id, withFacts(row)] as const),
        ...ended.map((row) => [row.id, row] as const)
      ])
    }
  }, [source, identities, rows, workers, finished, turns])
}
