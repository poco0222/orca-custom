import {
  clampConversationNameFirstPrompt,
  conversationNameSeed
} from '../../../shared/source-control/ai/generation/conversation-name-generation'
import { hasStructuredChatPromptText } from '../../../shared/agent-session/requests/structured-agent-session-first-prompt'
import {
  isAgentSessionContinuationPrompt,
  readAgentSessionContinuationSourceTitle
} from '../../../shared/agent-session/conversation-context/agent-session-continuation'
import { ownRetainedString } from '../../../shared/text/own-retained-string'
import { keepsAutomaticGeneration } from './structured-chat-automatic-generation'
import type { StructuredChatNamingDeps } from './structured-chat-naming-types'
import type { NamingRequest } from './structured-chat-naming-work'
export function createNamingPreparation(
  deps: StructuredChatNamingDeps,
  hostStartedAt: number,
  applicable: (request: NamingRequest) => boolean,
  setName: (
    store: NonNullable<ReturnType<StructuredChatNamingDeps['getStore']>>,
    record: NamingRequest['record'],
    name: string
  ) => Promise<void>,
  refresh: StructuredChatNamingDeps['onNamed']
) {
  return async function prepare(
    request: NamingRequest,
    desiredRequest: () => NamingRequest | undefined
  ): Promise<NamingRequest | null> {
    const store = deps.getStore()
    if (!store || desiredRequest() !== request || !applicable(request)) {
      return null
    }
    const { record, automatic } = request
    if (automatic && record.conversationName !== undefined) {
      return null
    }
    const proof = request.inputKey
      ? { key: request.inputKey, dispatchId: record.openAiNaming?.dispatchId }
      : undefined
    const workerTask =
      !proof && automatic && !record.providerContextBoundary ? deps.workerTaskTitle(record) : null
    if (workerTask) {
      if (workerTask.title) {
        await setName(store, record, workerTask.title)
      }
      return null
    }
    let firstPrompt = await (automatic
      ? deps.readFirstPrompt(record.sessionId, hostStartedAt, proof)
      : deps.readJournalFirstPrompt(record.sessionId))
    const dispatchTask = proof?.dispatchId
      ? deps.workerNamingTask?.(record.sessionId, proof.dispatchId)
      : undefined
    if (proof?.dispatchId) {
      // Only the verified task ID may unlock external use of its spec. Its title stays local.
      firstPrompt = dispatchTask && dispatchTask.id === firstPrompt ? dispatchTask.spec : ''
    }
    const localOnly =
      proof &&
      ((proof.dispatchId && !hasStructuredChatPromptText(firstPrompt)) ||
        isAgentSessionContinuationPrompt(firstPrompt.trim()) ||
        firstPrompt.includes(
          'You are working inside Orca, a multi-agent IDE. You are a dispatched worker.'
        ))
    firstPrompt = ownRetainedString(clampConversationNameFirstPrompt(firstPrompt))
    if ((!localOnly && !hasStructuredChatPromptText(firstPrompt)) || !applicable(request)) {
      return null
    }
    if (!automatic) {
      return { ...request, firstPrompt }
    }
    const seeded = await store.compareAndSetConversationName(
      record.sessionId,
      dispatchTask?.title ||
        readAgentSessionContinuationSourceTitle(firstPrompt) ||
        conversationNameSeed(firstPrompt),
      null,
      record.providerContextBoundary?.operationId ?? null,
      proof ? record.openAiNaming?.batch : undefined
    )
    if (!seeded?.conversationName) {
      return null
    }
    request.record = seeded
    request.firstPrompt = firstPrompt
    refresh(seeded.location.workspaceId, seeded.sessionId)
    const nextRequest = desiredRequest()
    if (nextRequest && nextRequest !== request && !nextRequest.automatic) {
      return { ...nextRequest, record: seeded }
    }
    return !localOnly &&
      nextRequest === request &&
      (proof || keepsAutomaticGeneration(deps.getSettings(), request.record))
      ? request
      : null
  }
}
