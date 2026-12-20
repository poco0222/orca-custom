import { useAppStore } from '@/store/index'
import type {
  PendingCreationCodexEdits,
  PendingWorktreeCreation,
  WorktreeCreationRequest
} from './pending-worktree-creation'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { structuredLaunchSeedOptions } from '../../../../../shared/native-chat/input/session-options/native-chat-session-option-defaults'
import {
  launchedChatOptions,
  rememberCodexLaunchEdits
} from '@/components/native-chat/session/options/native-chat-session-option-settings-write'
import {
  beginStructuredAgentSessionProvisionalLaunch,
  type StructuredAgentSessionProvisionalLaunch
} from '@/lib/agent-session/structured-agent-session-provisional-tab'
import type { AgentSessionLaunchPlan } from '@/lib/agent-session/launch/routing/agent-session-launch-plan'

type CodexLaunchFacts = {
  edits: PendingCreationCodexEdits | undefined
  launchInputs: WorktreeCreationRequest['launchInputs']
}

/** The composer's hand-set picks with the pending chat's later ones over them. */
export function mergedPendingCreationCodexEdits(
  request: PendingCreationCodexEdits | undefined,
  pending: PendingCreationCodexEdits | undefined
): PendingCreationCodexEdits | undefined {
  return request || pending ? { ...request, ...pending } : undefined
}

/** Remember a new workspace chat's hand-set Codex picks once it exists; seeds, presets, switches
 *  and this machine's seed for another host don't count. */
export function rememberPendingCreationCodexPicks(
  agent: string | null | undefined,
  launch: StructuredAgentSessionProvisionalLaunch | null | undefined,
  { edits, launchInputs }: CodexLaunchFacts
): void {
  if (
    agent !== 'codex' ||
    !launch ||
    !('executionHostId' in launch) ||
    !(edits?.model === true || edits?.effort === true)
  ) {
    return
  }
  const target = structuredAgentSessionTargetForHost(launch.executionHostId)
  rememberCodexLaunchEdits({
    target,
    edits,
    launched: launchedChatOptions(launchInputs),
    localSeedModel:
      target?.kind === 'local'
        ? structuredLaunchSeedOptions(useAppStore.getState().settings, 'codex', 'chat')?.model
        : undefined,
    settlement: launch.settlement
  })
}

/** A worktree's chat: the composer's hand-set picks with the pending chat's later ones over them. */
export function rememberWorktreeCreationCodexPicks(
  agent: string | null | undefined,
  launch: StructuredAgentSessionProvisionalLaunch | null | undefined,
  request: WorktreeCreationRequest,
  pending: PendingWorktreeCreation | undefined
): void {
  rememberPendingCreationCodexPicks(agent, launch, {
    edits: mergedPendingCreationCodexEdits(
      request.chatCodexEdits ?? pending?.request.chatCodexEdits,
      pending?.chatCodexEdits
    ),
    launchInputs: request.launchInputs
  })
}

/** Open a created folder workspace in its chat, remembering the chat's hand-set Codex picks, or
 *  reveal it when the launch is not a chat. */
export function openFolderWorkspaceChatOrReveal(args: {
  plan: AgentSessionLaunchPlan | null
  agentArgs: string | null | undefined
  worktreeId: string
  reveal: () => boolean
  codex: CodexLaunchFacts
}): void {
  if (args.plan?.route !== 'structured-native-chat') {
    args.reveal()
    return
  }
  const launch = beginStructuredAgentSessionProvisionalLaunch({
    plan: args.plan,
    hooks: {},
    declinedTerminal: { agentArgs: args.agentArgs },
    target: { worktreeId: args.worktreeId },
    beforeOpen: args.reveal
  })
  rememberPendingCreationCodexPicks(args.plan.agent, launch, args.codex)
}
