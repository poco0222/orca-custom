import { CODEX_TOKEN_USAGE_METHOD } from '../background-work/codex-subagent-activity'
import { CodexJournalCompactions } from './codex-structured-journal-compactions'
import { CodexContextUsageTracker } from './codex-context-usage'
import { createCodexProviderActivityReader } from '../../../native-chat/agent-session-wire/providers/provider-frame-activity'
import { readCodexItemStreamRecord } from '../items/codex-structured-item-stream-events'
import { readCodexTurnId } from '../../app-server/codex-structured-thread-facts'
import type { CodexStructuredSessionEvent } from '../session-lifecycle/codex-structured-session-state'
import type {
  CodexJournalTranslationAdmission,
  CodexJournalTranslatorDeps
} from './codex-structured-journal-contracts'
import { CodexJournalGenericFrames } from './codex-structured-journal-generic-frames'
import { CodexJournalGoals } from './codex-structured-journal-goals'
import { CodexJournalItems } from './codex-structured-journal-items'
import { CodexJournalPrompts } from './codex-structured-journal-prompts'
import { CodexJournalActiveTurns } from './codex-structured-journal-translation-turn-state'
import { CodexJournalTurnScopes } from './codex-journal-turn-scopes'
import { CodexJournalCommandTurn } from './codex-journal-command-turn'
import { CodexSubagentExecutions } from '../background-work/codex-subagent-executions'
import {
  CodexSubagentLinkage,
  type CodexRowAttribution
} from '../background-work/codex-subagent-linkage'

export function createCodexJournalTranslatorWriters(deps: CodexJournalTranslatorDeps) {
  const activeTurns = new CodexJournalActiveTurns()
  const activeTurn = (threadId: string): string | null => activeTurns.current(threadId)
  const primaryThreadId = (): string | null => deps.primaryThreadId?.() ?? null
  const commands = new CodexJournalCommandTurn()
  const turnScopes = new CodexJournalTurnScopes({
    sessionId: deps.sessionId,
    primaryThreadId,
    activeTurn,
    commandScope: (turnId) => commands.scopeFor(turnId)
  })
  // Translator and background tracker can feed the same frame; execution updates are idempotent.
  const executions = deps.subagentExecutions ?? new CodexSubagentExecutions()
  const { linkageFor } = new CodexSubagentLinkage({ primaryThreadId, executions })
  const attributionFor: CodexRowAttribution = (threadId, turnId) => ({
    ...linkageFor(threadId, turnId),
    turnScope: turnScopes.scopeFor(threadId, turnId)
  })
  const producerDeps = { ...deps, attributionFor }
  const genericFrames = new CodexJournalGenericFrames(
    {
      ...producerDeps,
      stopTurnId: (threadId, providerTurnId) => commands.journalTurnId(threadId, providerTurnId)
    },
    activeTurn
  )
  const items = new CodexJournalItems(
    producerDeps,
    activeTurn,
    (threadId, turnId) => genericFrames.suppress(threadId, turnId),
    (threadId) => executions.label(threadId)
  )
  const contextUsage = new CodexContextUsageTracker(deps.sink)
  let readActivity = createCodexProviderActivityReader()
  const resetActivity = (threadId: string): void => {
    if (threadId === primaryThreadId()) {
      readActivity = createCodexProviderActivityReader()
      deps.sink.setActivity?.(null)
    }
  }
  const publishActivity = (
    event: Extract<CodexStructuredSessionEvent, { type: 'notification' }>,
    admission: CodexJournalTranslationAdmission
  ): CodexJournalTranslationAdmission => {
    if (!admission.accepted || event.threadId !== primaryThreadId()) {
      return admission
    }
    const turnId = readCodexTurnId(event.params) ?? activeTurns.current(event.threadId)
    if (!turnId) {
      return admission
    }
    if (
      !deps.historyImport &&
      event.dispatchSequenceAtReceipt !== -1 &&
      turnId === activeTurns.current(event.threadId)
    ) {
      switch (event.method) {
        case 'turn/started':
          if (readCodexTurnId(event.params)) {
            deps.sink.observeOutput?.(turnId, '', 'start')
          }
          break
        case CODEX_TOKEN_USAGE_METHOD: {
          const usage = readCodexItemStreamRecord(
            readCodexItemStreamRecord(event.params).tokenUsage
          )
          const tokens = readCodexItemStreamRecord(usage.last).outputTokens
          if (readCodexTurnId(event.params) && typeof tokens === 'number') {
            deps.sink.observeOutput?.(turnId, '', tokens)
          }
          break
        }
        case 'item/agentMessage/delta':
        case 'item/plan/delta':
        case 'item/reasoning/summaryTextDelta':
        case 'item/reasoning/textDelta': {
          const { itemId, delta } = readCodexItemStreamRecord(event.params)
          if (itemId && typeof delta === 'string' && delta) {
            deps.sink.observeOutput?.(turnId, delta)
          }
          break
        }
        case 'item/started': {
          const item = readCodexItemStreamRecord(readCodexItemStreamRecord(event.params).item)
          if (
            item.type !== 'userMessage' &&
            item.type !== 'agentMessage' &&
            item.type !== 'plan' &&
            item.type !== 'reasoning'
          ) {
            deps.sink.observeOutput?.(turnId, '')
          }
        }
      }
    }
    if (event.method === 'turn/started') {
      return admission
    }
    const activity = readActivity(event.method, event.params, event.observedAt)
    if (activity !== undefined) {
      // A command's activity belongs to its journal turn, such as a /compact's.
      const journalTurnId = commands.journalTurnId(event.threadId, turnId)
      deps.sink.setActivity?.(
        activity
          ? {
              turnId: journalTurnId,
              text: activity.text,
              ...(activity.retry ? { retry: activity.retry } : {})
            }
          : null
      )
    }
    return admission
  }
  return {
    activeTurns,
    commands,
    executions,
    attributionFor,
    genericFrames,
    items,
    contextUsage,
    resetActivity,
    publishActivity,
    resetActivityReader: (threadId: string) => {
      if (threadId === primaryThreadId()) {
        readActivity = createCodexProviderActivityReader()
      }
    },
    clearActivity: () => {
      readActivity = createCodexProviderActivityReader()
      deps.sink.setActivity?.(null)
    },
    compactions: new CodexJournalCompactions(
      deps.sink,
      activeTurn,
      attributionFor,
      (threadId, turnId) => {
        commands.compacted(threadId, turnId)
        if (threadId === primaryThreadId()) {
          contextUsage.compacted()
        }
      }
    ),
    goals: new CodexJournalGoals(deps.sink, attributionFor),
    prompts: new CodexJournalPrompts(
      producerDeps,
      (threadId, itemId) => items.detailFor(threadId, itemId),
      activeTurn
    )
  }
}
