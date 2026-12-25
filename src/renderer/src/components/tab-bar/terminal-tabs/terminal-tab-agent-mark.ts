import {
  agentMarkFor,
  leadingAgentMark,
  type AgentMarkKind
} from '@/components/agent/status/mark/agent-mark'
import { entryWithRuntimeOrchestration } from '@/components/sidebar/workspace-card/activity/worktree-agent-row-orchestration'
import type { AppState } from '@/store/types'
import type { AgentDotState } from '../../../../../shared/agent-dot-state'
import { agentRowDisplayDotState } from '../../../../../shared/agent-row-dot-state'
import {
  getTerminalTabActivityFlags,
  hasUnreadAgentCompletionForTerminalTab,
  type TerminalTabActivityStatus
} from './terminal-tab-activity-status'

function dotStateOf(status: TerminalTabActivityStatus): AgentDotState | null {
  return status === 'active' || status === 'inactive' ? null : status
}

function statusMark(
  tabId: string,
  status: TerminalTabActivityStatus,
  state: Pick<
    AppState,
    'agentStatusByPaneKey' | 'agentStatusEpoch' | 'runtimeAgentOrchestrationByPaneKey'
  >
): AgentMarkKind | null {
  const shown = dotStateOf(status)
  if (shown === null || shown === 'permission') {
    return shown && agentMarkFor(shown)
  }
  const flags = getTerminalTabActivityFlags(state.agentStatusByPaneKey, state.agentStatusEpoch)
  const marks = (flags.get(tabId)?.entries ?? [])
    .filter((entry) => agentRowDisplayDotState({ state: entry.state, entry }) === shown)
    .map((entry) =>
      agentMarkFor(
        shown,
        entryWithRuntimeOrchestration(entry, state.runtimeAgentOrchestrationByPaneKey)
      )
    )
  // A status read from the terminal's title has no row behind it.
  return marks.length > 0 ? leadingAgentMark(marks) : agentMarkFor(shown)
}

/** The mark a tab's logo wears: its status, told apart by the rows that drive it; an end only until it is read. */
export function terminalTabAgentMark(
  tabId: string,
  status: TerminalTabActivityStatus,
  state: Parameters<typeof statusMark>[2] & Pick<AppState, 'unreadAgentCompletionPanes'>
): AgentMarkKind | null {
  const mark = statusMark(tabId, status, state)
  // A bell alone makes the tab unread without anything having finished.
  return mark === 'done' &&
    !hasUnreadAgentCompletionForTerminalTab(state.unreadAgentCompletionPanes, tabId)
    ? null
    : mark
}
