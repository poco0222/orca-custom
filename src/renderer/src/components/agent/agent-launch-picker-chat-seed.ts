import type { AgentPickerDefaultSettings } from '../../../../shared/agent-launch/picker/agent-launch-picker-defaults'
import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'

export type AgentPickerSeedSource = 'configured' | 'chat'

/** What an interactive chat seed reads: the remembered Codex pairs and the account they are keyed by. The picker key already names the owning host. */
export function agentPickerChatSeedKey(
  settings: AgentPickerDefaultSettings,
  seedSource: AgentPickerSeedSource
) {
  return (
    seedSource === 'chat' && [
      settings.nativeChatSessionOptions?.codex?.interactiveByAccount,
      settings.activeCodexManagedAccountId,
      settings.activeCodexManagedAccountIdsByRuntime?.host
    ]
  )
}

/** Remote createSupport returns the interactive chat seed, even in a settings picker. */
export function agentPickerNeedsChatSupport(
  entry: AgentPickerEntry,
  seedSource: AgentPickerSeedSource
): boolean {
  return entry.surfaces.includes('chat') && (entry.agent !== 'codex' || seedSource === 'chat')
}
