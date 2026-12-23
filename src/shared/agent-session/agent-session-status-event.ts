import type { AgentSessionStatusSummary, AgentSessionConversationName } from './agent-session-wire'
export type AgentSessionOutputRate = {
  tokensPerSecond: number
  approximate: boolean
  phase: 'live' | 'average'
}

/** Retain projections after child eviction; idle remains idle. Tabs decide list membership, never this feed. */
export type AgentSessionStatusEvent =
  | {
      type: 'outputRate'
      sessionId: string
      agent: AgentSessionStatusSummary['agent']
      rate: AgentSessionOutputRate | null
    }
  | {
      type: 'snapshot'
      sessions: AgentSessionStatusSummary[]
      namingActiveSessionIds?: string[]
      conversationNames?: AgentSessionConversationName[]
    }
  | { type: 'status'; session: AgentSessionStatusSummary }
  /** Deleted chats' sessions: readers drop their rows. Older hosts never send it; older readers
   *  ignore the unknown type and keep the rows until they reload. */
  | { type: 'removed'; sessionIds: string[] }
  | { type: 'end' }
