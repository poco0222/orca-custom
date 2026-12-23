import {
  clampConversationNameFirstPrompt,
  conversationNameSeed
} from '../../../shared/source-control/ai/generation/conversation-name-generation'
import { hasStructuredChatPromptText } from '../../../shared/agent-session/requests/structured-agent-session-first-prompt'
import { isAgentSessionContinuationPrompt } from '../../../shared/agent-session/conversation-context/agent-session-continuation'
import type { AcceptedNamingTask } from '../agent-session-journal/journal-writer-changes'
import type { StructuredChatNamingDeps } from './structured-chat-naming-types'
import { activeNamingBatch, newChatNamingBatch } from './openai-chat-name'
import { ownRetainedString } from '../../../shared/text/own-retained-string'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'

type Store = NonNullable<ReturnType<StructuredChatNamingDeps['getStore']>>
export function workerNaming(
  deps: StructuredChatNamingDeps,
  generationStillCurrent: (store: Store, record: AgentSessionRecord) => boolean,
  setName: (store: Store, record: AgentSessionRecord, name: string) => Promise<void>,
  refresh: StructuredChatNamingDeps['onNamed'],
  warn: (id: string, error: unknown) => void
) {
  const workerJobs = new Map<string, string>()
  async function nameAcceptedTask(sessionId: string, input: AcceptedNamingTask) {
    const store = deps.getStore()
    const record = store?.getRecord(sessionId)
    if (
      !store ||
      !record ||
      record.conversationNameSource === 'user' ||
      record.forkedFrom ||
      deps.isBotHomeChat?.(record)
    ) {
      return
    }
    const batch = newChatNamingBatch(deps, record.location)
    const { dispatchId, taskId, runId } = input
    if (!batch || input.submittedAt < batch || record.namedWorkerDispatches?.includes(dispatchId)) {
      return
    }
    const task = deps.workerNamingTask?.(sessionId, dispatchId, runId)
    if (!task || task.id !== taskId) {
      return
    }
    const prompt = ownRetainedString(clampConversationNameFirstPrompt(task.spec))
    const seed = task.title || conversationNameSeed(prompt)
    const claimed = await store.compareAndSetConversationName(
      sessionId,
      seed,
      undefined,
      record.providerContextBoundary?.operationId ?? null,
      undefined,
      { batch, dispatchId, claim: true }
    )
    if (!claimed) {
      return
    }
    const current = () =>
      generationStillCurrent(store, claimed) && batch === newChatNamingBatch(deps, claimed.location)
    if (!current()) {
      return
    }
    refresh(claimed.location.workspaceId, sessionId)
    if (
      !hasStructuredChatPromptText(prompt) ||
      isAgentSessionContinuationPrompt(prompt.trim()) ||
      prompt.includes(
        'You are working inside Orca, a multi-agent IDE. You are a dispatched worker.'
      )
    ) {
      return
    }
    workerJobs.set(sessionId, dispatchId)
    try {
      const result = await deps.generateOpenAi?.(prompt, current)
      if (result && 'exhausted' in result) {
        if (batch === activeNamingBatch(deps.getSettings())) {
          deps.pauseOpenAi?.(batch)
        }
      } else if (result && current()) {
        await setName(store, claimed, result.name)
      }
    } finally {
      if (workerJobs.get(sessionId) === dispatchId) {
        workerJobs.delete(sessionId)
        refresh(claimed.location.workspaceId, sessionId)
      }
    }
  }

  return {
    acceptedTask: (id: string, task: AcceptedNamingTask) => {
      void nameAcceptedTask(id, task).catch((error) => warn(id, error))
    },
    active: () => workerJobs.keys()
  }
}
