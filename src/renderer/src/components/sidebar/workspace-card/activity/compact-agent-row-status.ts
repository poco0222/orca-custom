import { useState } from 'react'
import { agentStateLabel } from '@/components/agent/status/AgentStateDot'
import type { DashboardAgentRow as DashboardAgentRowData } from '@/components/dashboard/rows/dashboard-agent-row'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { resolveRowProgramStatus } from '@/lib/program-status/agent-row-presentation'
import {
  compactAgentStatusLine,
  compactAgentStatusNotice
} from '../../../../../../shared/agent-status/presentation/agent-compact-status'
import { formatAgentTypeLabel } from '../../../../../../shared/agent-status/presentation/agent-type-label'
import type { ProgramStatusPresentation } from '../../../../../../shared/program-status/presentation'

function compactStatusLabels(t: Translate): { stopping: string; monitoring: string } {
  return {
    stopping: t('components.native-chat.status.stopping', 'Stopping…'),
    monitoring: agentStateLabel('monitoring', t)
  }
}

/** What the agent itself reported, or null when it has said nothing yet. */
export function getCompactAgentStatus(
  agent: DashboardAgentRowData,
  now: number,
  lastAssistantMessageOverride?: string,
  presentation: ProgramStatusPresentation = resolveRowProgramStatus(agent).presentation,
  t?: Translate
): string | null {
  return compactAgentStatusLine({
    entry: agent.entry,
    state: agent.state,
    presentation,
    now,
    labels: compactStatusLabels(t ?? translate),
    ...(lastAssistantMessageOverride !== undefined
      ? { lastAssistantMessage: lastAssistantMessageOverride }
      : {})
  })
}

/** The provider or role name for a row that shows no icon; '' when its name already says it. */
export function getCompactAgentFallbackLabel(agent: DashboardAgentRowData): string {
  // Why: child rows without descriptions use their role as primary text; repeating its formatted label adds no information.
  if (agent.rowSource === 'subagent' && agent.entry.prompt?.trim() === agent.agentType.trim()) {
    return ''
  }
  return formatAgentTypeLabel(agent.agentType)
}

/** What a compact row says after its name; null when it has nothing to add. */
export function useCompactAgentRowStatus(
  agent: DashboardAgentRowData,
  now: number,
  presentation: ProgramStatusPresentation,
  t: Translate,
  choosingSendTarget: boolean
): string | null {
  // Hold assistant text per positive turn clock; derive during render so a discarded render cannot cache a message
  // and the hold is never one commit behind the message it replaces.
  const turn = agent.entry.stateStartedAt
  const currentMessage = agent.entry.lastAssistantMessage?.trim() ?? ''
  const turnHoldable = agent.state === 'working' && turn > 0
  const [held, setHeld] = useState<{ turn: number; message: string } | null>(null)
  if (turnHoldable && currentMessage) {
    if (held?.turn !== turn || held.message !== currentMessage) {
      setHeld({ turn, message: currentMessage })
    }
  } else if (!turnHoldable && held !== null) {
    setHeld(null)
  }
  const stableMessage =
    turnHoldable && !currentMessage && held?.turn === turn ? held.message : undefined
  // Choosing a send target needs each agent's latest output; the tree itself shows only state notices.
  return choosingSendTarget
    ? getCompactAgentStatus(agent, now, stableMessage, presentation, t)
    : compactAgentStatusNotice({
        entry: agent.entry,
        state: agent.state,
        presentation,
        now,
        labels: compactStatusLabels(t)
      })
}
