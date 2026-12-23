import type { AgentSessionNamingError } from '../../../shared/agent-session/agent-session-wire'
import type { NamingInputProof } from '../agent-session-journal/journal-naming-prompt'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { AgentSessionRecordStore } from '../../runtime/agent-session/records/agent-session-record-store'
import type { AgentGenerationFailureOutput } from '../../text-generation/failures/agent-failure-output'
import type { StructuredAgentSessionLogger } from '../agent-session-wire/host/structured-agent-session-logger'

/** null means unavailable/canceled: no failure to display or retry. */
export type StructuredChatNameGeneration =
  | { name: string }
  | { error: string; errorCode?: string; failureOutput?: AgentGenerationFailureOutput }
  | null

export type StructuredChatNamingDeps = {
  getStore: () => Pick<
    AgentSessionRecordStore,
    'getRecord' | 'compareAndSetConversationName' | 'setUserConversationName'
  > | null
  getSettings: () => Pick<
    GlobalSettings,
    'openAiChatNamingEnabledAt' | 'nativeChatAutoName' | 'sourceControlAi' | 'antigravityChatNaming'
  >
  isBotWorkspace?: (workspaceId: string) => boolean
  workerNamingTask?: (
    sessionId: string,
    dispatchId: string,
    runId: string
  ) => { id: string; spec: string; title: string | null } | undefined
  generateOpenAi?: (
    prompt: string,
    stillCurrent: () => boolean
  ) => Promise<{ name: string } | { exhausted: true } | null>
  pauseOpenAi?: (batch: number) => void
  readFirstPrompt: (
    sessionId: string,
    hostStartedAt: number,
    proof?: NamingInputProof
  ) => Promise<string>
  /** The current context's first prompt, for a name the user asked for again. */
  readJournalFirstPrompt: (sessionId: string) => Promise<string>
  now?: () => number
  workerTaskTitle: (record: AgentSessionRecord) => { title: string } | null
  isWorkerChat?: (record: AgentSessionRecord) => boolean
  isBotHomeChat?: (record: AgentSessionRecord) => boolean
  generate: (
    record: AgentSessionRecord,
    firstPrompt: string,
    shouldExecute?: () => boolean
  ) => Promise<StructuredChatNameGeneration>
  onNamed: (workspaceId: string, sessionId: string) => void
  logger: StructuredAgentSessionLogger
  wait?: (ms: number) => Promise<void>
}

export type StructuredChatNamingFailure = AgentSessionNamingError & { forName: string }
