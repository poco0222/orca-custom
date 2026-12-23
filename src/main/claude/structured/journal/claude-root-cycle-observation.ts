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

export function observeClaudeResponseUsage(
  ctx: ClaudeMessageJournalContext,
  message: Record<string, unknown>,
  envelope: ClaudeMessageEnvelope
): void {
  if (
    ctx.replaying ||
    ctx.outputStream ||
    envelope.parentToolUseId !== null ||
    envelope.role !== 'assistant' ||
    !ctx.turn.id ||
    !envelope.messageId
  ) {
    return
  }
  const reply = claudeRecord(message.message)
  const tokens = claudeRecord(reply?.usage)?.output_tokens
  if (reply?.stop_reason && typeof tokens === 'number') {
    ctx.sink.observeOutput?.(ctx.turn.id, '', tokens)
  }
}

export type ClaudeOutputState = {
  outputRequest?: number
  outputStream?: string
}

export function resetClaudeOutput(ctx: ClaudeOutputState): void {
  ctx.outputRequest = undefined
  ctx.outputStream = undefined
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
    ctx.outputRequest = at
    ctx.outputStream = undefined
    return
  }
  if (message.type === 'result') {
    resetClaudeOutput(ctx)
    return
  }
  if (!turn || message.type !== 'stream_event') {
    return
  }
  const event = claudeRecord(message.event)
  if (event?.type === 'message_start') {
    ctx.outputStream = turn
    if (ctx.outputRequest !== undefined) {
      ctx.sink.observeOutput?.(turn, '', 'start', at - ctx.outputRequest)
      ctx.outputRequest = undefined
    }
  }
  if (text) {
    ctx.sink.observeOutput?.(turn, text)
  }
  if (ctx.outputStream !== turn) {
    return
  }
  if (event?.type === 'message_delta' && claudeRecord(event.delta)?.stop_reason) {
    const tokens = claudeRecord(event.usage)?.output_tokens
    if (typeof tokens === 'number') {
      ctx.sink.observeOutput?.(turn, '', tokens)
    }
  }
  if (event?.type === 'message_stop') {
    ctx.sink.observeOutput?.(turn, '')
    ctx.outputStream = undefined
  }
}
