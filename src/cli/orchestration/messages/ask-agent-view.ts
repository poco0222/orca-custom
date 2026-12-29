import { renderCommand } from '../recovery/orchestration-mutation-recovery'
import { resolveOrchestrationCliExecutable } from '../recovery/orchestration-recovery-command'
import type { LegacyCompatibilityResult } from '../../../shared/orchestration/mailbox/orchestration-check-output'
import type { OrchestrationAgentView } from '../agent-view'
import { withReceiptNext } from '../receipt-next-text'

export type AskResult = {
  answer: string | null
  messageId: string | null
  threadId: string
  timedOut: boolean
  timeoutMs?: number
  cancelled?: boolean
  connectionLost?: boolean
  answerMessageId?: string | null
  pending?: boolean
  /** Why no answer came: the question went unanswered, and what to do now. */
  told?: 'unanswered' | 'dropped'
  notice?: string | null
  next?: string
  legacyCompatibility?: LegacyCompatibilityResult
}

type AskFields = {
  answer?: string
  messageId: string | null
  threadId?: string
  pending?: true
  timedOut?: true
  timeoutMs?: number
  cancelled?: true
  connectionLost?: true
  told?: 'unanswered' | 'dropped'
  notice?: string
  next?: string
}

type AskContext = {
  from: string | undefined
  flags: ReadonlyMap<string, string | boolean>
  timeoutMs: number
}

export function askResumeCommand(value: AskResult, args: AskContext): string | undefined {
  if (!value.timedOut || value.messageId === null) {
    return undefined
  }
  const environment = args.flags.get('environment')
  return renderCommand([
    resolveOrchestrationCliExecutable(),
    'orchestration',
    'ask',
    ...(typeof environment === 'string' ? ['--environment', environment] : []),
    ...(args.flags.has('pairing-code') ? ['--pairing-code', '<same pairing code>'] : []),
    ...(args.from ? ['--from', args.from] : []),
    ...(args.flags.has('dispatch-capability')
      ? ['--dispatch-capability', '<same dispatch capability>']
      : []),
    '--resume',
    value.messageId,
    '--timeout-ms',
    String(value.timeoutMs ?? args.timeoutMs)
  ])
}

export function askView(args: AskContext): OrchestrationAgentView<AskResult, AskFields> {
  // Report the server's effective budget, which may be clamped below the requested timeout.
  const waitedMs = (value: AskResult): number => value.timeoutMs ?? args.timeoutMs
  return {
    fields: (value) => {
      const resume = askResumeCommand(value, args)
      return {
        answer: value.answer ?? undefined,
        messageId: value.messageId,
        threadId: value.threadId && value.threadId !== value.messageId ? value.threadId : undefined,
        pending: value.pending ? true : undefined,
        timedOut: value.timedOut ? true : undefined,
        timeoutMs: value.timedOut ? waitedMs(value) : undefined,
        cancelled: value.cancelled ? true : undefined,
        connectionLost: value.connectionLost ? true : undefined,
        told: value.told,
        notice: value.notice ?? undefined,
        next: resume
          ? `Resume waiting; do not ask again: ${resume}`
          : value.legacyCompatibility?.resumeRequired
            ? `Resume with: ${value.legacyCompatibility.resumeCommand}`
            : value.next
      }
    },
    text: (fields, value) =>
      fields.answer ??
      fields.notice ??
      withReceiptNext(askStatusLine(value, waitedMs(value)), fields),
    failure: (value) => {
      if (value.legacyCompatibility?.resumeRequired) {
        return {
          code: 'ask_resume_required',
          message: `Question ${value.messageId} was committed; resume it to wait for the answer.`,
          exitCode: 75
        }
      }
      if (value.timedOut) {
        const resume = askResumeCommand(value, args)
        return {
          code: 'ask_timeout',
          message: resume
            ? `ask timeout after ${waitedMs(value)}ms; question ${value.messageId} is still pending. Resume waiting; do not ask again: ${resume}`
            : `ask timeout after ${waitedMs(value)}ms; question identity was not returned, so it cannot be resumed safely.`
        }
      }
      return value.cancelled
        ? {
            code: value.connectionLost ? 'ask_connection_closed' : 'ask_cancelled',
            message: `ask ${value.connectionLost ? 'connection closed' : 'cancelled'} (question ${value.messageId})`
          }
        : undefined
    }
  }
}

function askStatusLine(value: AskResult, waitedMs: number): string {
  if (value.pending) {
    return `Question ${value.messageId} sent.`
  }
  if (value.legacyCompatibility?.resumeRequired) {
    return `Question ${value.messageId} committed.`
  }
  if (value.timedOut) {
    return `Question ${value.messageId ?? '(unknown id)'} is still pending after ${waitedMs}ms.`
  }
  if (value.told) {
    return `Question ${value.messageId} went unanswered.`
  }
  return `Wait for question ${value.messageId} ${value.connectionLost ? 'lost its connection' : 'was cancelled'}.`
}
