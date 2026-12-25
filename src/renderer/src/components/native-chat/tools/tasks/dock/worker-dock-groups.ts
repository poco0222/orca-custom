import { useCallback, useEffect, useMemo, useState } from 'react'
import type { WorkerDockRowView } from './WorkerDockRow'
import { workerDockClearable } from '../../../../../../../shared/orchestration/dock/worker-dock'
import { workerDockIsAgentKind, workerDockIsSubagentKind } from './worker-dock-labels'
import type { AgentMarkKind } from '@/components/agent/status/mark/agent-mark'
import {
  compareWorkerDockCardRows,
  workerDockMark,
  type WorkerDockRowFacts
} from './worker-dock-card-order'
import type { WorkerDockStopAllScope } from './WorkerDockHeadActions'

export type WorkerDockIdentity = {
  id: string
  /** Absent on an orchestration worker's identity. */
  kind?: string
  state: WorkerDockRowView['state']
  changedAt?: number | null
  ownerActionsAvailable?: boolean
  settlement?: string | null
} & WorkerDockRowFacts

type Rows = ReadonlyMap<string, WorkerDockRowView>

function kindOf(row: WorkerDockIdentity, rows: Rows): string {
  return row.kind ?? rows.get(row.id)?.kind ?? 'worker'
}

/** The card's rows: agents first, then background commands, each in the card's own order. A held
 *  order keeps rows from jumping under the pointer, but never keeps a row that left and never hides
 *  one that arrived: it joins the end of its own group, so a new agent never lands under the
 *  commands. The label sits inside the first command row, so row indices, keyboard moves, scroll
 *  anchors and detail reads all stay one-per-row. */
export function useWorkerDockGroupedOrder(identities: readonly WorkerDockIdentity[], rows: Rows) {
  const isCommand = useCallback(
    (row: WorkerDockIdentity) => !workerDockIsAgentKind(kindOf(row, rows)),
    [rows]
  )
  const sorted = useMemo(
    () =>
      [...identities].sort(
        (a, b) =>
          Number(isCommand(a)) - Number(isCommand(b)) ||
          compareWorkerDockCardRows(
            { ...a, kind: kindOf(a, rows), retired: rows.get(a.id)?.retired },
            { ...b, kind: kindOf(b, rows), retired: rows.get(b.id)?.retired }
          )
      ),
    [identities, rows, isCommand]
  )
  const [held, setHeld] = useState<readonly WorkerDockIdentity[] | null>(null)
  const current = useMemo(() => new Map(sorted.map((row) => [row.id, row])), [sorted])
  const items = useMemo(() => {
    if (!held) {
      return sorted
    }
    const kept = held.flatMap((row) => current.get(row.id) ?? [])
    const keptIds = new Set(kept.map((row) => row.id))
    const merged = [...kept, ...sorted.filter((row) => !keptIds.has(row.id))]
    return [...merged.filter((row) => !isCommand(row)), ...merged.filter(isCommand)]
  }, [held, sorted, current, isCommand])
  if (
    held &&
    (held.length !== items.length || held.some((row, index) => row.id !== items[index].id))
  ) {
    setHeld(items)
  }
  let workers = 0
  let subagents = 0
  for (const row of items) {
    const kind = kindOf(row, rows)
    if (workerDockIsSubagentKind(kind)) {
      subagents++
    } else if (workerDockIsAgentKind(kind)) {
      workers++
    }
  }
  return {
    sorted,
    items,
    /** An order is being held. */
    holding: held !== null,
    setHeld,
    isCommand,
    counts: { workers, subagents, commands: items.length - workers - subagents }
  }
}

/** The pill names the most pressing row of either group: a failed command outranks a running agent. */
export function workerDockTopRow(
  identities: readonly WorkerDockIdentity[],
  rows: Rows
): WorkerDockIdentity | undefined {
  return identities.reduce<WorkerDockIdentity | undefined>(
    (best, row) =>
      !best ||
      compareWorkerDockCardRows(
        { ...row, kind: kindOf(row, rows), retired: rows.get(row.id)?.retired },
        { ...best, kind: kindOf(best, rows), retired: rows.get(best.id)?.retired }
      ) < 0
        ? row
        : best,
    undefined
  )
}

/** Stop all is the chat's own untargeted stop: it names no target, so it ends whatever subagents and
 *  commands the chat runs when it lands, listed or not, and never orchestration workers. With workers
 *  listed beside it, it says so ("Stop subagents and commands"); otherwise it is plain "Stop all". */
export function workerDockStopAllScope(
  items: readonly WorkerDockIdentity[],
  rows: Rows
): WorkerDockStopAllScope {
  return items.some((row) => kindOf(row, rows) === 'worker') ? 'subagents-and-commands' : 'all'
}

/** A failed command is listed that Clear never removes: the bulk Clear then says it clears workers. */
export function workerDockClearNamesWorkers(
  items: readonly WorkerDockIdentity[],
  isCommand: (row: WorkerDockIdentity) => boolean
): boolean {
  return items.some(
    (row) =>
      isCommand(row) &&
      (row.state === 'failed' || row.state === 'unexpected') &&
      !workerDockClearable(row)
  )
}

/** The pill's mark: its top row's, but with no agent at work a running command speaks for the monitors and
 *  workflows beside it. */
export function workerDockTopMark(
  top: WorkerDockIdentity | undefined,
  identities: readonly WorkerDockIdentity[],
  rows: Rows
): AgentMarkKind | null {
  const markOf = (row: WorkerDockIdentity) =>
    workerDockMark({ ...row, kind: kindOf(row, rows), retired: rows.get(row.id)?.retired })
  const mark = top ? markOf(top) : null
  if (mark !== 'running') {
    return mark
  }
  const agentRuns = identities.some(
    (row) => workerDockIsAgentKind(kindOf(row, rows)) && markOf(row) === 'running'
  )
  return !agentRuns && identities.some((row) => markOf(row) === 'command') ? 'command' : mark
}

/** The row the pill names, and its details: the pill names a worker the host has not sent yet, so
 *  this asks for the window around it. */
export function useWorkerDockTop(
  identities: readonly WorkerDockIdentity[],
  rows: Rows,
  loadWindow: (anchor: string) => void
): {
  top: WorkerDockIdentity | undefined
  topRow: WorkerDockRowView | undefined
  topMark: AgentMarkKind | null
} {
  const top = useMemo(() => workerDockTopRow(identities, rows), [identities, rows])
  const topRow = top ? rows.get(top.id) : undefined
  const missingTop = top && !topRow ? top.id : null
  useEffect(() => {
    if (missingTop) {
      loadWindow(missingTop)
    }
  }, [missingTop, loadWindow])
  return { top, topRow, topMark: workerDockTopMark(top, identities, rows) }
}
