import type { StructuredAgentSessionDeliveryLoopDeps } from '../delivery/structured-agent-session-delivery-loop-deps'
import type { StructuredAgentSessionHostSession } from '../host/structured-agent-session-host-types'
import { StructuredAgentSessionInputNotAdmitted } from '../delivery/structured-agent-session-input-admission'
import { agentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../../../shared/agent-session/failures/agent-session-failure-words'
import type { AgentJournalMessageItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionJournal } from '../../agent-session-journal/journal-store'
import type { AgentSessionExecutionOptions } from '../../../../shared/agent-session/options/protocol/agent-session-execution-options'
import type { StructuredAgentSessionAdmitFreshInput } from '../delivery/structured-agent-session-input-admission'

/** What Orca put ahead of the person's own message: whole leading blocks, or the leading
 *  characters of the one text block their words were merged into. */
export type AgentSessionPrependedContext = { blocks: number } | { textChars: number }

export type StructuredAgentSessionDispatchInput = {
  /** A live batch may only be delivered to this turn. */
  liveTurnId?: string
  sessionId: string
  clientMessageId: string
  body: AgentJournalMessageItem
  /** Orca's context at the head of `body`, so the adapter can tell it from the person's words. */
  prependedContext?: AgentSessionPrependedContext
  /** Apply immutable submission choices only to this dispatch. */
  executionOptions?: AgentSessionExecutionOptions
  /** Abort only before provider write, preserving the original signal reason so the host knows it was unwritten. */
  signal?: AbortSignal
  fence: number
  /** Preserve submission time as the opened turn’s requestedAt. */
  requestedAt?: number
  beforeDispatch?: () => Promise<void>
  /** Whether the host still owns this exact child after asynchronous preparation. */
  isCurrent?: () => boolean
  admitFreshInput?: StructuredAgentSessionAdmitFreshInput
  /** Mark preparation before choices mutate the provider. */
  onInputPreparation?: () => void
  /** Checkpoint between choice application and execution-evidence capture. */
  onExecutionSnapshot?: () => void
}

export function liveInputNotDelivered() {
  return {
    state: 'rejected' as const,
    ...agentSessionFailureWords(
      agentSessionFailureFact('notDelivered', { neverReachedAgent: true }),
      { surface: 'rejection' }
    )
  }
}

export function refuseLiveInput(): never {
  throw new StructuredAgentSessionInputNotAdmitted(liveInputNotDelivered())
}

// Never stored: every journal open returns an unhanded queued send to its cards.
type LiveBinding = { turnId: string; child: object }
const liveBatchTurns = new WeakMap<AgentSessionJournal, Map<string, LiveBinding>>()
export function liveBatchBinding(journal: AgentSessionJournal, id: string) {
  return liveBatchTurns.get(journal)?.get(id)
}

export function bindLiveBatchTurn(
  journal: AgentSessionJournal,
  id: string,
  binding: LiveBinding | undefined,
  replace = false
) {
  if (binding === undefined) {
    if (replace) {
      liveBatchTurns.delete(journal)
    }
    return
  }
  const bound = replace
    ? new Map<string, LiveBinding>()
    : (liveBatchTurns.get(journal) ?? new Map())
  liveBatchTurns.set(journal, bound.set(id, binding))
}

export function unbindLiveBatchTurn(journal: AgentSessionJournal, id: string) {
  const bound = liveBatchTurns.get(journal)
  bound?.delete(id)
  if (bound?.size === 0) {
    liveBatchTurns.delete(journal)
  }
}

/** A live batch keeps its turn until its handover starts or it is rejected; a throw keeps it queued. */
export async function withLiveBatchTurn<T, S extends { clientMessageId: string }>(
  journal: AgentSessionJournal,
  submission: S,
  run: (submission: S & { liveTurnId?: string }) => Promise<T>
): Promise<T> {
  const liveTurnId = liveBatchBinding(journal, submission.clientMessageId)?.turnId
  const result = await run(liveTurnId === undefined ? submission : { ...submission, liveTurnId })
  unbindLiveBatchTurn(journal, submission.clientMessageId)
  return result
}

export function assertLiveInputTurn(
  expected: string | undefined,
  active: string | null | undefined
) {
  if (expected !== undefined && expected !== active) {
    refuseLiveInput()
  }
}

export async function prepareLiveBatch(
  deps: StructuredAgentSessionDeliveryLoopDeps,
  sessionId: string,
  session: StructuredAgentSessionHostSession,
  { clientMessageId }: { clientMessageId: string },
  work: Awaited<ReturnType<StructuredAgentSessionDeliveryLoopDeps['currentWork']>>
) {
  const target = liveBatchBinding(session.journal, clientMessageId)
  if (target) {
    const child = session.child
    if (
      !child ||
      child !== target.child ||
      child.close ||
      child.phase !== 'ready' ||
      work?.activeTurnId() !== target.turnId ||
      (await deps.childOnOtherAccount?.(sessionId))
    ) {
      await session.journal.resolveDispatch({
        clientMessageId,
        fence: deps.conversationFence(sessionId),
        ...liveInputNotDelivered()
      })
      unbindLiveBatchTurn(session.journal, clientMessageId)
      return 'continue' as const
    }
    return {
      ok: true as const,
      awaited: { generation: child.generation, fence: child.fence },
      clientMessageId,
      readiness: null,
      before: deps.deliveryOrder.beforeSend(sessionId, clientMessageId)
    }
  }
  return undefined
}
