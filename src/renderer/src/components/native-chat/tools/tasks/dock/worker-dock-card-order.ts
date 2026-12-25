import type { AgentMarkKind } from '@/components/agent/status/mark/agent-mark'
import type { WorkerDockEntry } from '../../../../../../../shared/orchestration/dock/worker-dock'

/** What a listed row's state alone does not say, read from its worker's record or its own ending. */
export type WorkerDockRowFacts = {
  /** It ended, and stays listed a while. */
  finished?: 'done' | 'stopped'
  /** Its turn is over, with this many commands still running, or none but other work. */
  leftRunning?: { commands: number }
  /** Who has to answer it; the dock's own state tells the two apart no further. */
  waitsOn?: 'person' | 'coordinator'
  /** How its latest turn ended short, with its task still open. */
  cutShort?: 'stopped' | 'failed'
}

export type WorkerDockMarkedRow = WorkerDockRowFacts & {
  state: WorkerDockEntry['state']
  kind?: string
  retired?: boolean
}

/** The mark a row draws; null while its state is not known. */
export function workerDockMark(row: WorkerDockMarkedRow): AgentMarkKind | null {
  if (row.finished || row.retired) {
    return row.finished ?? 'done'
  }
  if (row.waitsOn) {
    return 'question'
  }
  switch (row.state) {
    case 'needs-you':
    case 'waiting':
    case 'coordinator':
      return 'question'
    case 'failed':
    case 'unexpected':
      return 'failed'
    case 'starting':
    case 'running':
    case 'saving':
    case 'stopping':
      return row.kind === 'command' ? 'command' : 'running'
    case 'idle':
      if (row.cutShort) {
        return row.cutShort
      }
      return !row.leftRunning ? 'idle' : row.leftRunning.commands > 0 ? 'command' : 'running'
    case 'unavailable':
      return null
  }
}

// A person waiting outranks a failure, which outranks live work; a question for the coordinator needs nobody here.
const TIER: Record<AgentMarkKind, number> = {
  question: 0,
  failed: 1,
  running: 2,
  command: 3,
  stopped: 5,
  idle: 6,
  done: 7
}

function tierOf(row: WorkerDockMarkedRow): number {
  const mark = workerDockMark(row)
  const needsYou = row.state === 'needs-you' || row.waitsOn === 'person'
  return mark === null || (mark === 'question' && !needsYou) ? 4 : TIER[mark]
}

type OrderedRow = WorkerDockMarkedRow & { id: string; changedAt?: number | null }

/** The card's order, and the pill's pick (its first row): what waits on you, failures, work, then rest;
 *  within a tier the most recently changed first, and a row with no time after one that has it. */
export function compareWorkerDockCardRows(a: OrderedRow, b: OrderedRow): number {
  const aChanged = a.changedAt ?? null
  const bChanged = b.changedAt ?? null
  return (
    tierOf(a) - tierOf(b) ||
    Number(aChanged === null) - Number(bChanged === null) ||
    (bChanged ?? 0) - (aChanged ?? 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
}
