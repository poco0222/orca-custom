import { useMemo } from 'react'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { agentRowDisplayDotState } from '../../../../../../../shared/agent-row-dot-state'
import {
  sessionWorkerAsksCoordinator,
  type OrchestrationSessionWorker
} from '../../../../../../../shared/orchestration-session-workers'
import { commandsLeftRunning } from '@/components/agent/status/mark/agent-mark'
import { workerStatusPaneKey } from '@/components/agent/status/mark/use-worker-sender-mark'
import { useNativeChatWorkers } from '../../../native-chat-workers-context'
import type { WorkerDockRowFacts } from './worker-dock-card-order'
import type { WorkerDockRowView } from './WorkerDockRow'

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

/** The dock's workers with what their records add: whom one waits for, and how a resting one came to rest. */
export function useWorkerDockSessionWorkers(
  identities: readonly Identity[] | undefined,
  rows: ReadonlyMap<string, WorkerDockRowView>
): { identities: readonly Identity[] | undefined; rows: ReadonlyMap<string, WorkerDockRowView> } {
  const workers = useNativeChatWorkers()
  const turns = useWorkerTurns(workers)
  return useMemo(() => {
    const records = new Map(workers.map((worker) => [worker.dispatchId, worker]))
    const withFacts = <Row extends Identity>(row: Row): Row => {
      const { dispatchId, state } = row
      const facts = workerFacts(state, records.get(dispatchId), turns.get(dispatchId))
      return facts ? { ...row, ...facts } : row
    }
    return {
      identities: identities?.map(withFacts),
      rows: new Map([...rows].map(([id, row]) => [id, withFacts(row)]))
    }
  }, [identities, rows, workers, turns])
}
