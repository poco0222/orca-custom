import { useCallback } from 'react'
import { entryWithRuntimeOrchestration } from '@/components/sidebar/workspace-card/activity/worktree-agent-row-orchestration'
import { useAgentStatusSelector } from '@/runtime/agent-status/use-agent-status'
import { useAppStoreEntry } from '@/store/use-app-store-keys'
import type { AgentDotState } from '../../../../../../shared/agent-dot-state'
import { agentRowDisplayDotState } from '../../../../../../shared/agent-row-dot-state'
import type { AgentMessageSender } from '../../../../../../shared/agent-session/journal/agent-session-message-source'
import { parseOrcaSessionAddress } from '../../../../../../shared/agent-session/identity/orca-session-address'
import { chatPaneKey } from '../../../../../../shared/agent-session/view/chat-pane-address'
import type { AgentStatusEntry } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import type { OrchestrationSessionWorker } from '../../../../../../shared/orchestration-session-workers'
import {
  commandsLeftRunning,
  coordinatorSenderMark,
  workerSenderMark,
  type SenderMark
} from './agent-mark'

/** The pane whose status row is this worker's own. */
export function workerStatusPaneKey(
  worker: Pick<OrchestrationSessionWorker, 'chatSessionId' | 'paneKey'>
): string | null {
  return worker.chatSessionId ? chatPaneKey(worker.chatSessionId) : worker.paneKey
}

const leftCommandsOf = (entry: AgentStatusEntry | undefined): number =>
  commandsLeftRunning(entry?.children)
const dotOf = (entry: AgentStatusEntry | undefined): AgentDotState | undefined =>
  entry && agentRowDisplayDotState({ state: entry.state, entry })

function senderPaneKey(sender: AgentMessageSender | undefined): string | null {
  const sessionId =
    sender && (sender.party.orcaSessionId ?? parseOrcaSessionAddress(sender.party.address))
  return sessionId ? chatPaneKey(sessionId) : null
}

/** The mark a chat row draws for a worker that sent it; `senderDot` is what the row already knows of its sender. */
export function useWorkerSenderMark(
  worker: OrchestrationSessionWorker | undefined,
  sender: AgentMessageSender | undefined,
  senderDot: AgentDotState | undefined
): SenderMark {
  const paneKey = worker ? workerStatusPaneKey(worker) : senderPaneKey(sender)
  const leftCommands = useAgentStatusSelector(paneKey, leftCommandsOf)
  const ownDot = useAgentStatusSelector(paneKey, dotOf)
  return workerSenderMark(worker, senderDot ?? (worker ? ownDot : undefined), leftCommands)
}

const NO_MARK: SenderMark = { mark: null }

/** The mark a worker's chat draws for the coordinator that sent it a row; none for any other sender. */
export function useCoordinatorSenderMark(
  sender: AgentMessageSender | undefined,
  senderDot: AgentDotState | undefined
): SenderMark {
  const paneKey = sender?.relation === 'coordinator' ? senderPaneKey(sender) : null
  const orchestration = useAppStoreEntry('runtimeAgentOrchestrationByPaneKey', paneKey)
  const markOf = useCallback(
    (entry: AgentStatusEntry | undefined) =>
      coordinatorSenderMark(
        senderDot,
        entry &&
          entryWithRuntimeOrchestration(entry, orchestration && { [entry.paneKey]: orchestration })
      ),
    [senderDot, orchestration]
  )
  const mark = useAgentStatusSelector(paneKey, markOf)
  if (!paneKey) {
    return NO_MARK
  }
  // Its own prompt waits on the reader; any other question it has is put to a coordinator of its own.
  const asksReader =
    senderDot === 'waiting' || senderDot === 'blocked' || senderDot === 'permission'
  return { mark, asksCoordinator: mark === 'question' && !asksReader }
}
