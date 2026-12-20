import { useAppStore } from '@/store/index'
import type { PendingWorktreeCreation, WorktreeCreationRequest } from './pending-worktree-creation'
import type { StructuredAgentLaunchSettlement } from '@/lib/agent-session/launch/continuation/structured-agent-launch-settlement'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { structuredLaunchSeedOptions } from '../../../../../shared/native-chat/input/session-options/native-chat-session-option-defaults'
import {
  codexLaunchPicks,
  rememberInteractiveCodexLaunchPicks
} from '@/components/native-chat/session/options/native-chat-session-option-settings-write'

/** Remember a pending chat's own Codex edits once its chat exists; seeds, presets and switches don't count. */
export function rememberPendingCreationCodexPicks(
  edits: PendingWorktreeCreation['chatCodexEdits'],
  launch: { executionHostId: string; settlement: Promise<StructuredAgentLaunchSettlement> },
  launchInputs: WorktreeCreationRequest['launchInputs']
): void {
  if (!edits) {
    return
  }
  const target = structuredAgentSessionTargetForHost(launch.executionHostId)
  const seeded =
    target?.kind === 'local'
      ? structuredLaunchSeedOptions(useAppStore.getState().settings, 'codex', 'chat')?.model
      : undefined
  const picks = codexLaunchPicks(
    { model: edits?.model === true, effort: edits?.effort === true },
    launchInputs?.chatSessionOptions,
    seeded
  )
  rememberInteractiveCodexLaunchPicks(target, picks, launch.settlement)
}
