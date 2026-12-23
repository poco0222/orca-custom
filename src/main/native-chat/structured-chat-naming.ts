import { workerNaming } from './conversation-naming/worker-naming'
import type {
  StructuredChatNameGeneration,
  StructuredChatNamingDeps
} from './conversation-naming/structured-chat-naming-types'
import { chatNamingFailure } from '../../shared/text-generation/chat-naming-failure-copy'
import {
  createStructuredChatNamingWork,
  type NamingRequest
} from './conversation-naming/structured-chat-naming-work'
import type { StructuredAgentSessionStatusObserverOptions } from './agent-session-wire/observations/structured-agent-session-status-observation'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import type { AgentSessionStatusSummary } from '../../shared/agent-session/agent-session-wire'
import { createNamingPreparation } from './conversation-naming/structured-chat-naming-prepare'
import { activeNamingBatch, newChatNamingBatch } from './conversation-naming/openai-chat-name'
import { ownRetainedString } from '../../shared/text/own-retained-string'
import { sliceAtCodeUnitLimit } from '../../shared/text/surrogate-safe-text-slice'
import {
  formatAgentGenerationFailureOutputForDisplay,
  type AgentGenerationFailureOutput
} from '../text-generation/failures/agent-failure-output'
import type {
  StructuredAgentSessionConversationNaming,
  StructuredChatNamingFailure
} from './agent-session-wire/host/structured-agent-session-host-types'
import { neverThrowingStructuredAgentSessionLogger } from './agent-session-wire/host/structured-agent-session-logger'
import { createStructuredChatProviderNamer } from './conversation-naming/structured-chat-provider-name'

const GENERATION_RETRY_DELAYS_MS = [2000, 4000]
const NAMING_ERROR_LIMIT = 1024
const FAILURE_OUTPUT_ENTRIES = 32
const waitFor = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
type NamingStore = NonNullable<ReturnType<StructuredChatNamingDeps['getStore']>>
type NamingRunFailure = Exclude<StructuredChatNameGeneration, null | { name: string }>
export function createStructuredChatNamingHandler(deps: StructuredChatNamingDeps) {
  const contextId = (chat: AgentSessionRecord) => chat.providerContextBoundary?.operationId ?? null
  const awaitingAcceptance = new Map<string, string>()
  const attempted = new Map<string, string | null>()
  const failures = new Map<
    string,
    { context: string | null; failure: StructuredChatNamingFailure }
  >()
  const failureOutputs = new Map<string, AgentGenerationFailureOutput>()
  const now = deps.now ?? Date.now
  const hostStartedAt = now()
  const logger = neverThrowingStructuredAgentSessionLogger(deps.logger)
  const warn = (sessionId: string, error: unknown) =>
    logger.warn('Chat name generation failed', {
      scope: 'conversation-name',
      sessionId,
      error
    })
  const refresh = (workspaceId: string, sessionId: string) => {
    try {
      deps.onNamed(workspaceId, sessionId)
    } catch (error) {
      warn(sessionId, error)
    }
  }
  const currentContext = (sessionId: string, context: string | null) => {
    const record = deps.getStore()?.getRecord(sessionId)
    return !!record && contextId(record) === context
  }
  const applicable = (request: NamingRequest) => {
    const store = deps.getStore()
    return (
      !!store &&
      generationStillCurrent(store, request.record) &&
      (!request.automatic || deps.getSettings().nativeChatAutoName !== false) &&
      (!request.inputKey ||
        request.record.openAiNaming?.batch === activeNamingBatch(deps.getSettings()))
    )
  }
  const work = createStructuredChatNamingWork({
    applicable,
    prepare: createNamingPreparation(deps, hostStartedAt, applicable, setName, refresh),
    execute: async (request, firstPrompt) => {
      if (!applicable(request)) {
        return
      }
      if (request.inputKey && request.record.openAiNaming) {
        const { batch } = request.record.openAiNaming
        const result = await deps.generateOpenAi?.(firstPrompt, () => applicable(request))
        const store = deps.getStore()
        if (result && 'exhausted' in result) {
          if (activeNamingBatch(deps.getSettings()) === batch) {
            deps.pauseOpenAi?.(batch)
          }
        } else if (result && store && applicable(request)) {
          await setName(store, request.record, result.name)
        }
        return
      }
      const name = await generateName(
        request.record,
        firstPrompt,
        request.record.conversationName ?? '',
        request.automatic ? GENERATION_RETRY_DELAYS_MS : [],
        () => applicable(request)
      )
      const store = deps.getStore()
      if (name && store && applicable(request)) {
        await setName(store, request.record, name)
      }
    },
    changed: (record) => refresh(record.location.workspaceId, record.sessionId),
    warn
  })
  const failure = (sessionId: string) => {
    const entry = failures.get(sessionId)
    return entry && currentContext(sessionId, entry.context) ? entry.failure : undefined
  }
  const forget = (sessionId: string) => (
    failures.delete(sessionId),
    failureOutputs.delete(sessionId)
  )
  const fail = (record: AgentSessionRecord, forName: string, failure: NamingRunFailure) => {
    const message = ownRetainedString(sliceAtCodeUnitLimit(failure.error, NAMING_ERROR_LIMIT))
    const failedAt = Math.max(now(), (failures.get(record.sessionId)?.failure.failedAt ?? 0) + 1)
    failures.set(record.sessionId, {
      context: contextId(record),
      failure: { message, failedAt, forName, messageCode: failure.errorCode }
    })
    failureOutputs.delete(record.sessionId)
    if (failure.failureOutput) {
      failureOutputs.set(record.sessionId, failure.failureOutput)
      for (const oldest of failureOutputs.keys()) {
        if (failureOutputs.size <= FAILURE_OUTPUT_ENTRIES) {
          break
        }
        failureOutputs.delete(oldest)
      }
    }
    refresh(record.location.workspaceId, record.sessionId)
  }
  async function generateName(
    record: AgentSessionRecord,
    firstPrompt: string,
    forName: string,
    retryDelays: readonly number[],
    stillCurrent: () => boolean
  ): Promise<string | null> {
    attempted.set(record.sessionId, contextId(record))
    for (let attempt = 0; stillCurrent(); attempt += 1) {
      let failure: NamingRunFailure
      try {
        const result = await deps.generate(record, firstPrompt, stillCurrent)
        if (!result) {
          return null
        }
        if ('name' in result && result.name) {
          return result.name
        }
        failure = 'error' in result ? result : chatNamingFailure('noName')
      } catch (error) {
        warn(record.sessionId, error)
        failure = chatNamingFailure('agentNotRun')
      }
      if (!stillCurrent()) {
        return null
      }
      const delay = retryDelays[attempt]
      if (delay === undefined) {
        if (stillCurrent()) {
          fail(record, forName, failure)
        }
        return null
      }
      await (deps.wait ?? waitFor)(delay)
      if (!stillCurrent()) {
        return null
      }
    }
    return null
  }
  async function setName(store: NamingStore, record: AgentSessionRecord, name: string) {
    const named = await store.compareAndSetConversationName(
      record.sessionId,
      name,
      record.conversationName ?? null,
      contextId(record),
      undefined,
      record.openAiNaming
    )
    if (named) {
      forget(record.sessionId)
      refresh(named.location.workspaceId, named.sessionId)
    }
  }
  const generationStillCurrent = (store: NamingStore, record: AgentSessionRecord) => {
    const current = store.getRecord(record.sessionId)
    return (
      current !== null &&
      current.conversationNameSource !== 'user' &&
      current.openAiNaming?.dispatchId === record.openAiNaming?.dispatchId &&
      current.openAiNaming?.batch === record.openAiNaming?.batch &&
      current.conversationName === record.conversationName &&
      contextId(current) === contextId(record)
    )
  }
  const workers = workerNaming(deps, generationStillCurrent, setName, refresh, warn)
  const observe = (
    summary: AgentSessionStatusSummary,
    options: StructuredAgentSessionStatusObserverOptions
  ): void => {
    const key = options.firstInputSubmissionKey
    const started = summary.status === 'working' || summary.status === 'attention'
    if (
      options.replay ||
      key === null ||
      (!started && (!key || awaitingAcceptance.get(summary.sessionId) !== key))
    ) {
      return
    }
    try {
      const record = deps.getStore()?.getRecord(summary.sessionId)
      if (!record || attempted.get(summary.sessionId) === contextId(record)) {
        return
      }
      const ticket = record.openAiNaming

      const batch = newChatNamingBatch(deps, record.location)
      // Only ordinary chats use a first-input proof. A worker can still seed its title locally.
      if (
        ticket?.batch &&
        ticket.batch === batch &&
        !ticket.dispatchId &&
        !deps.isWorkerChat?.(record)
      ) {
        if (
          record.providerContextBoundary ||
          !key ||
          ticket.consumed ||
          record.conversationName ||
          record.forkedFrom ||
          record.conversationNameSource === 'user' ||
          deps.isBotHomeChat?.(record)
        ) {
          return
        }
        if (options.acceptedSendKey !== undefined) {
          const [epoch, id] = JSON.parse(key)
          if (options.acceptedSendKey !== `${epoch}:${id}`) {
            // The first working/attention status can precede acceptance, even for an already idle turn.
            awaitingAcceptance.set(summary.sessionId, key)
            return
          }
        }
        attempted.set(summary.sessionId, contextId(record))
        awaitingAcceptance.delete(summary.sessionId)
        work.run(record, true, key)
      } else if (summary.status === 'working') {
        attempted.set(summary.sessionId, contextId(record))
        work.run(record, true)
      }
    } catch (error) {
      warn(summary.sessionId, error)
    }
  }
  const naming: StructuredAgentSessionConversationNaming = {
    creationBatch: (location) => newChatNamingBatch(deps, location),
    publishName: refresh,
    acceptedTask: workers.acceptedTask,
    activeSessionIds: () => [...new Set([...work.activeSessionIds(), ...workers.active()])],
    failure,
    failureOutput: (sessionId) => {
      const output = failure(sessionId) ? failureOutputs.get(sessionId) : undefined
      return output ? formatAgentGenerationFailureOutputForDisplay(output) : null
    },
    regenerate: (sessionId) => {
      const record = deps.getStore()?.getRecord(sessionId)
      if (!record) {
        return false
      }
      work.run(record, false)
      return true
    },
    setUserName: async (sessionId, name, write, onApplied, expectation) => {
      const store = deps.getStore()
      if (!store?.getRecord(sessionId)) {
        return null
      }
      const { record, applied, changed } = await store.setUserConversationName(
        sessionId,
        name,
        write,
        expectation
      )
      if (applied) {
        forget(sessionId)
      }
      refresh(record.location.workspaceId, sessionId)
      if (applied) {
        onApplied?.(record)
      }
      if (applied && write === 'release' && deps.getSettings().nativeChatAutoName !== false) {
        work.run(record, false)
      }
      return { name: record.conversationName ?? null, applied, changed }
    },
    setProviderName: createStructuredChatProviderNamer(deps, forget, refresh)
  }
  return Object.assign(observe, naming)
}
