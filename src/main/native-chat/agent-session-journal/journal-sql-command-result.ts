import { readJournalDomainSubmissionBody } from './journal-domain-submission-records'
import { journalDomainSubmission } from './journal-domain-status-inputs'
import { JournalSqlScope } from './journal-sql-scope'
import { journalDomainPublicCursor } from './journal-domain-context-replacement'
import { claimJournalSqlItemInputs } from './journal-sql-item-claims'
import type { AgentJournalCursor } from '../../../shared/agent-session/journal/agent-session-journal-identity'
import type { AgentJournalRenderItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { agentJournalItemForWire } from '../agent-session-wire/publication/history/agent-session-item-wire-form'
import { journalPreviewSkeleton } from './journal-preview-item-projection'
import type Database from '../../sqlite/sync-database'
import type { JournalWriterCommand } from './journal-writer-command'
import type {
  AcceptedNamingTask,
  JournalWriterCommit,
  JournalWriterPublication
} from './journal-writer-changes'
import { applyJournalWriterEffect, type JournalWriterCoordinate } from './journal-writer-effects'
import {
  readJournalDomainQueueRevision,
  readJournalDomainWaitingCardCount
} from './journal-domain-queue-revision'

export function finishJournalSqlCommand(
  db: Database.Database,
  stateDirectory: string,
  command: JournalWriterCommand,
  result: JournalWriterPublication & {
    cursor: JournalWriterCommit['cursor']
    publicCursor?: AgentJournalCursor
    inputChanged: boolean
  },
  value: unknown,
  coordinates: readonly JournalWriterCoordinate[],
  invalidatedItemIds: string[] = []
): JournalWriterCommit {
  const physicalEpoch = coordinates.at(-1)?.epoch ?? command.target.epoch
  const cursor =
    result.publicCursor ??
    (result.cursor.epoch !== physicalEpoch
      ? result.cursor
      : journalDomainPublicCursor(
          db,
          { sessionId: command.target.sessionId, epoch: physicalEpoch },
          result.cursor.sequence
        ))
  const publicCoordinates = coordinates.map((position) => ({ ...position, epoch: cursor.epoch }))
  const claims =
    coordinates.length > 0
      ? claimJournalSqlItemInputs(db, stateDirectory, command, result)
      : { referencedUploads: result.referencedUploads ?? [] }
  const receiptWritten =
    coordinates.length > 0 ||
    command.effects?.some(
      (effect) => effect.kind === 'store' && effect.mutation.input.kind === 'rewind-complete'
    )
  const effects = receiptWritten
    ? (command.effects ?? []).map((effect) =>
        applyJournalWriterEffect(db, stateDirectory, effect, publicCoordinates)
      )
    : []
  // Main-thread commit consumers only inspect metadata/placements; shorten oversized bodies before postMessage.
  // A history catch-up publishes a whole import at once, so its messages go as skeletons.
  const historyCatchUp = isHistoryCatchUp(command)
  const boundedItems = result.items.map((item) =>
    historyCatchUp && item.body.kind === 'message'
      ? journalPreviewSkeleton(item)
      : agentJournalItemForWire(item).item
  )
  const acceptedNamingTasks =
    historyCatchUp || result.resetPrompts || command.operation.kind === 'epoch-replace'
      ? []
      : acceptedTasks(db, command.target, result)
  const publication: JournalWriterPublication = {
    ...(acceptedNamingTasks.length ? { acceptedNamingTasks } : {}),
    ...(result.resetPrompts || command.operation.kind === 'epoch-replace'
      ? { resetPrompts: true as const }
      : {}),
    ...(result.promptDispatches !== undefined ? { promptDispatches: result.promptDispatches } : {}),
    items: boundedItems,
    ...(result.insertedItemIds !== undefined ? { insertedItemIds: result.insertedItemIds } : {}),
    cards: result.cards,
    ...(result.insertedCardIds !== undefined ? { insertedCardIds: result.insertedCardIds } : {}),
    receipts: result.receipts.map((receipt) => ({
      ...receipt,
      cursor: { ...receipt.cursor, epoch: cursor.epoch }
    })),
    ...(result.removedItemIds !== undefined ? { removedItemIds: result.removedItemIds } : {}),
    invalidatedItemIds,
    ...(result.placements !== undefined ? { placements: result.placements } : {}),
    ...(result.acceptedInputs !== undefined ? { acceptedInputs: result.acceptedInputs } : {}),
    ...(result.editDeadline !== undefined ? { editDeadline: result.editDeadline } : {}),
    referencedUploads: claims.referencedUploads
  }
  const queue = readJournalDomainQueueRevision(db, command.target.sessionId)
  const queueWaitingCount = commandMayChangeWaitingCards(
    command.operation.kind,
    result.cards.length
  )
    ? readJournalDomainWaitingCardCount(db, command.target.sessionId, queue.epoch)
    : undefined
  return {
    cursor,
    inputChanged:
      result.inputChanged ||
      coordinates.some(
        (position) => position.epoch === queue.epoch && position.seq === queue.revision
      ),
    queueRevision: `${queue.epoch}:${queue.revision}`,
    ...(queueWaitingCount !== undefined ? { queueWaitingCount } : {}),
    keys: [],
    inputKeys: [],
    items: [
      ...result.items.map((item) => ({
        itemId: item.itemId,
        deleted: false as const,
        revision: item.revision,
        sequence: item.sequence,
        sequenceIndex: item.sequenceIndex ?? 0
      })),
      ...(result.removedItemIds ?? []).map((itemId) => ({
        itemId,
        deleted: true as const,
        revision: 0
      }))
    ],
    publication,
    value: publicJournalSqlValue(command, value, cursor, boundedItems),
    ...('goals' in claims ? { goals: claims.goals } : {}),
    effects,
    ...(receiptWritten && command.effects ? { receiptWritten: true as const } : {})
  }
}

// A provider echo can settle a send without an explicit dispatch row, and vice versa.
function acceptedTasks(
  db: Database.Database,
  target: JournalWriterCommand['target'],
  result: JournalWriterPublication
) {
  const tasks: AcceptedNamingTask[] = []
  if (!result.receipts.length && !result.promptDispatches?.length) {
    return tasks
  }
  const ids = new Set(result.receipts.map((receipt) => receipt.clientMessageId))
  for (const row of result.promptDispatches ?? []) {
    if (row.state === 'accepted') {
      ids.add(row.clientMessageId)
    }
  }
  const scope = new JournalSqlScope(db, target.sessionId, target.epoch)
  for (const id of ids) {
    const send = journalDomainSubmission(scope, id)
    if (send?.dispatchState !== 'accepted' || send.recovered) {
      continue
    }
    const body = readJournalDomainSubmissionBody(db, target, id)
    const task = body?.from?.orchestration
    if (body?.role === 'user' && !body.origin && task?.message === 'task') {
      tasks.push({
        dispatchId: task.dispatchId,
        runId: task.runId,
        taskId: task.taskId,
        submittedAt: send.submittedAt
      })
    }
  }
  return tasks
}

function isHistoryCatchUp(command: JournalWriterCommand): boolean {
  return (
    command.operation.kind === 'steps' &&
    command.operation.steps.some(
      (step) => step.kind === 'settlement' && step.resolution.kind === 'history-catch-up'
    )
  )
}

function publicJournalSqlValue(
  command: JournalWriterCommand,
  value: unknown,
  cursor: AgentJournalCursor,
  boundedItems: AgentJournalRenderItem[]
): unknown {
  const operation = command.operation.kind
  if (operation === 'lifecycle' && command.operation.takenStop) {
    return value
  }
  if (operation === 'steps' && value && typeof value === 'object') {
    return 'items' in value ? { ...value, cursor, items: boundedItems } : { ...value, cursor }
  }
  if (
    operation === 'item' ||
    operation === 'item-claiming' ||
    operation === 'prompt-mutate' ||
    operation === 'shutdown-cut'
  ) {
    return value && typeof value === 'object' ? { ...value, cursor } : value
  }
  if (
    operation === 'submission' ||
    operation === 'dispatch' ||
    operation === 'lifecycle' ||
    operation === 'tombstone' ||
    operation === 'goal-withdraw' ||
    operation === 'context-clear' ||
    operation === 'context-rewind' ||
    operation === 'rewind-cut' ||
    operation === 'epoch-replace' ||
    operation === 'stop' ||
    operation === 'queue-resume' ||
    operation === 'queue-reopen'
  ) {
    return value == null ? value : cursor
  }
  if (operation === 'stop-accept' && value && typeof value === 'object') {
    return { ...value, mark: cursor }
  }
  return value
}

export function journalSqlInputCoordinates(
  epoch: string,
  positions: readonly {
    kind: 'submission' | 'dispatch' | 'queue-reopen'
    cursor: AgentJournalCursor
  }[]
): JournalWriterCoordinate[] {
  return positions.map((position) => ({
    kind: position.kind === 'queue-reopen' ? 'tombstone' : position.kind,
    epoch,
    seq: position.cursor.sequence
  }))
}

function commandMayChangeWaitingCards(
  kind: JournalWriterCommand['operation']['kind'],
  cardChanges: number
): boolean {
  if (cardChanges > 0) {
    return true
  }
  switch (kind) {
    case 'open':
    case 'fork-install':
    case 'epoch-replace':
    case 'context-clear':
    case 'queue-insert':
    case 'queue-update':
    case 'queue-hold':
    case 'queue-return':
    case 'queue-withdraw':
    case 'queue-move':
    case 'queue-steer':
    case 'automatic-submission':
    case 'queue-batch':
    case 'send-admission':
    case 'submission':
    case 'dispatch':
    case 'handover':
    case 'accept-late':
    case 'late-dispatch':
    case 'pending-unknown':
    case 'pending-reject':
    case 'queued-reject':
    case 'hold-unsent':
    case 'stop-accept':
      return true
    case 'command-open':
    case 'command-settle':
    case 'context-rewind':
    case 'dead-generation-settle':
    case 'edit-lease':
    case 'goal-withdraw':
    case 'item':
    case 'item-claiming':
    case 'lifecycle':
    case 'prompt-mutate':
    case 'queue-reopen':
    case 'queue-reopen-mark':
    case 'queue-resume':
    case 'rewind-cut':
    case 'shutdown-cut':
    case 'stale-settle':
    case 'start-failure-settle':
    case 'steps':
    case 'stop':
    case 'tombstone':
    case 'unheld-turns-settle':
      return false
  }
}
