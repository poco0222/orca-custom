import { claudeSessionStateEndsTurn } from '../turns/claude-session-state-turn-over'
import type { ClaudeMessageJournalContext } from './claude-message-journaling'
import { claudeRecord, type ClaudeMessageEnvelope } from './claude-structured-item-translation'
import type { AgentJournalTurnScope } from '../../../../shared/agent-session/journal/agent-session-journal-turn-scope'
import type { ClaudeContextFacts } from '../../context-usage/claude-context-facts'
import type { ClaudeStructuredSessionEvent } from '../lifecycle/claude-structured-session-event'
import { journalClaudeFullAccessRefusal } from '../permissions/claude-full-access-refusal-notice'
import type { ClaudeOpenTurn } from '../turns/claude-open-turn'
import { isRootClaudeFrame } from '../turns/claude-turn-opening'
import type { ClaudeJournalTranslatorDeps } from './claude-journal-translator-contract'

type ClaudeRootCycleObservationDeps = {
  context: Pick<ClaudeContextFacts, 'observe'>
  turn: Pick<
    ClaudeOpenTurn,
    'observeProviderCycleStart' | 'observeProviderCycleWork' | 'inputChoiceWorkObserved'
  >
  deps: ClaudeJournalTranslatorDeps
  turnScope: () => AgentJournalTurnScope
}

/** Observe root provider-cycle boundaries, context facts, and full-access refusal fallback. */
export function observeClaudeRootCycleFrame(
  event: Extract<ClaudeStructuredSessionEvent, { type: 'message' }>,
  { context, turn, deps, turnScope }: ClaudeRootCycleObservationDeps
): void {
  context.observe(event.message, event.observedAt ?? Date.now())
  // Root init starts a cycle; replays after root work fold into it, while task frames do not mark cycle work.
  if (!isRootClaudeFrame(event.message)) {
    return
  }
  if (event.message.type === 'system' && event.message.subtype === 'init') {
    turn.observeProviderCycleStart()
  } else if (
    event.startsTurn === true ||
    event.message.type === 'assistant' ||
    event.message.type === 'stream_event'
  ) {
    turn.observeProviderCycleWork()
    turn.inputChoiceWorkObserved ||=
      event.message.type !== 'assistant' ||
      event.message.is_api_error_message !== true ||
      event.startedSend != null
  }
  // Checked on every root frame: an approved plan settles the fallback without a new init.
  journalClaudeFullAccessRefusal(deps, turnScope)
}

export function observeClaudeApproval(
  ctx: ClaudeMessageJournalContext,
  producer: { agentId?: string; providerParentRef?: string }
): void {
  if (ctx.turn.id && !ctx.replaying && !producer.agentId && !producer.providerParentRef) {
    ctx.sink.observeOutput?.(ctx.turn.id, '')
  }
}

export function observeClaudeResponseUsage(
  ctx: ClaudeMessageJournalContext,
  message: Record<string, unknown>,
  envelope: ClaudeMessageEnvelope,
  at: number
): void {
  if (
    ctx.replaying ||
    ctx.outputStream ||
    message.isReplay ||
    envelope.parentToolUseId !== null ||
    envelope.role !== 'assistant' ||
    !ctx.turn.id ||
    !envelope.messageId ||
    ctx.outputIds?.has(envelope.messageId) ||
    (ctx.outputMessage && ctx.outputMessage !== envelope.messageId)
  ) {
    return
  }
  const reply = claudeRecord(message.message)
  const tokens = claudeRecord(reply?.usage)?.output_tokens
  if (
    reply?.stop_reason &&
    typeof tokens === 'number' &&
    Number.isSafeInteger(tokens) &&
    tokens > 0
  ) {
    if (ctx.outputRequest !== undefined) {
      ctx.sink.observeOutput?.(ctx.turn.id, '', 'start', at - ctx.outputRequest)
      ctx.outputRequest = undefined
    }
    rememberOutput(ctx, envelope.messageId)
    ctx.sink.observeOutput?.(ctx.turn.id, '', tokens)
  }
}

export type ClaudeOutputState = {
  outputRequest?: number
  outputStream?: string
  outputMessage?: string
  outputIds?: Set<string>
  duplicateStream?: boolean
  outputStartUuid?: string
}

function rememberOutput(ctx: ClaudeOutputState, id: string): void {
  const ids = (ctx.outputIds ??= new Set<string>())
  ids.add(id)
  if (ids.size > 256) {
    const first = ids.values().next().value
    if (first !== undefined) {
      ids.delete(first)
    }
  }
}

export function resetClaudeOutput(ctx: ClaudeOutputState): void {
  ctx.outputRequest = undefined
  ctx.outputStream = undefined
  ctx.outputMessage = undefined
  ctx.duplicateStream = false
}

// The CLI can echo a submitted user message only when the first response starts.
export function observeClaudeOutputFrame(
  ctx: ClaudeMessageJournalContext,
  message: Record<string, unknown>,
  at: number,
  text: string | null
): void {
  if (ctx.replaying || !isRootClaudeFrame(message)) {
    return
  }
  const turn = ctx.turn.id
  if (
    message.type === 'system' &&
    message.subtype === 'status' &&
    message.status === 'requesting'
  ) {
    if (ctx.outputMessage) {
      rememberOutput(ctx, ctx.outputMessage)
    }
    ctx.outputMessage = undefined
    ctx.duplicateStream = false
    ctx.outputRequest = at
    ctx.outputStream = undefined
    return
  }
  if (message.type === 'result' || claudeSessionStateEndsTurn(message)) {
    resetClaudeOutput(ctx)
    return
  }
  if (!turn || message.type !== 'stream_event') {
    return
  }
  const event = claudeRecord(message.event)
  if (event?.type === 'message_start') {
    const id = claudeRecord(event.message)?.id
    // A new request can reuse a gateway ID. Keep rejecting old assistant echoes until its stream starts.
    const uuid = typeof message.uuid === 'string' ? message.uuid : undefined
    const replay = uuid !== undefined && uuid === ctx.outputStartUuid
    if (ctx.outputStream === turn && (replay || (id && id === ctx.outputMessage))) {
      return
    }
    if (typeof id === 'string' && !ctx.outputStream && !replay) {
      ctx.outputIds?.delete(id)
    }
    ctx.outputStartUuid = uuid
    ctx.outputMessage = typeof id === 'string' && id ? id : undefined
    ctx.duplicateStream =
      replay || Boolean(ctx.outputMessage && ctx.outputIds?.has(ctx.outputMessage))
    if (ctx.duplicateStream) {
      return
    }
    ctx.outputStream = turn
    if (ctx.outputRequest !== undefined) {
      ctx.sink.observeOutput?.(turn, '', 'start', at - ctx.outputRequest)
      ctx.outputRequest = undefined
    }
  }
  if (ctx.duplicateStream) {
    return
  }
  if (text) {
    ctx.sink.observeOutput?.(turn, text)
  }
  if (ctx.outputStream !== turn) {
    return
  }
  if (event?.type === 'message_delta' && claudeRecord(event.delta)?.stop_reason) {
    const tokens = claudeRecord(event.usage)?.output_tokens
    if (typeof tokens === 'number' && Number.isSafeInteger(tokens) && tokens > 0) {
      if (ctx.outputMessage) {
        if (ctx.outputIds?.has(ctx.outputMessage)) {
          return
        }
        rememberOutput(ctx, ctx.outputMessage)
      } else {
        ctx.sink.observeOutput?.(turn, '', 'partial')
      }
      ctx.sink.observeOutput?.(turn, '', tokens)
    }
  }
  if (event?.type === 'message_stop') {
    ctx.sink.observeOutput?.(turn, '')
    ctx.outputStream = undefined
  }
}
