import type { HostNotificationSettings, NotificationSettings } from './notification-settings-types'

type SourceGateSettings = HostNotificationSettings

/** The desktop's per-source preferences. */
export function isNotificationSourceEnabled(
  settings: SourceGateSettings,
  source: string,
  agentState: string | undefined
): boolean {
  if (!settings.enabled) {
    return false
  }
  if (source === 'terminal-bell') {
    return settings.terminalBell
  }
  if (source !== 'agent-task-complete') {
    return true
  }
  return agentState === 'blocked' || agentState === 'waiting' || agentState === 'needs-input'
    ? settings.agentNeedsInput
    : settings.agentTaskComplete
}

export function alertsOnViewedPrompts(
  settings: Pick<NotificationSettings, 'suppressWhenFocused'> | undefined
): boolean {
  return settings?.suppressWhenFocused === false
}
