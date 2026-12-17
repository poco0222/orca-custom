import type { NotificationSettings } from '../../../shared/notifications/notification-settings-types'
import type { PersistedState } from '../../../shared/orca-profiles/persisted-state-types'
import { getDefaultNotificationSettings } from '../../../shared/notifications/notification-settings-defaults'
import { normalizeVisibleExecutionHostIds } from '../../../shared/execution-host/execution-host'

export function normalizeNotificationSettings(value: unknown): NotificationSettings {
  const defaults = getDefaultNotificationSettings()
  const candidate =
    value && typeof value === 'object' ? (value as Partial<NotificationSettings>) : {}
  const rawSoundId = (candidate as { customSoundId?: unknown }).customSoundId
  const customSoundId =
    rawSoundId === 'system' ||
    rawSoundId === 'none' ||
    rawSoundId === 'two-tone' ||
    rawSoundId === 'bong' ||
    rawSoundId === 'thump' ||
    rawSoundId === 'blip' ||
    rawSoundId === 'sonar' ||
    rawSoundId === 'blop' ||
    rawSoundId === 'ding' ||
    rawSoundId === 'clack' ||
    rawSoundId === 'beep' ||
    rawSoundId === 'custom'
      ? rawSoundId
      : rawSoundId === 'orca' || rawSoundId === 'chime'
        ? 'two-tone'
        : rawSoundId === 'pop'
          ? 'blop'
          : typeof candidate.customSoundPath === 'string'
            ? 'custom'
            : defaults.customSoundId
  const rawVolume = candidate.customSoundVolume
  const customSoundVolume =
    typeof rawVolume === 'number' && Number.isFinite(rawVolume)
      ? Math.min(100, Math.max(0, rawVolume))
      : defaults.customSoundVolume
  // Validate fields individually: spreading disk JSON can admit truthy strings and invalid paths.
  const booleanOr = (raw: unknown, fallback: boolean): boolean =>
    typeof raw === 'boolean' ? raw : fallback
  return {
    enabled: booleanOr(candidate.enabled, defaults.enabled),
    agentTaskComplete: booleanOr(candidate.agentTaskComplete, defaults.agentTaskComplete),
    // Upgrades inherit the old shared toggle so turning completions off never starts new alerts.
    agentNeedsInput: booleanOr(
      candidate.agentNeedsInput,
      booleanOr(candidate.agentTaskComplete, defaults.agentNeedsInput)
    ),
    terminalBell: booleanOr(candidate.terminalBell, defaults.terminalBell),
    suppressWhenFocused: booleanOr(candidate.suppressWhenFocused, defaults.suppressWhenFocused),
    customSoundId,
    customSoundPath:
      typeof candidate.customSoundPath === 'string'
        ? candidate.customSoundPath
        : defaults.customSoundPath,
    customSoundVolume,
    mutedNotificationSourceIds: normalizeMutedNotificationSourceIds(
      candidate.mutedNotificationSourceIds
    ),
    notifyHiddenWorkspaces: booleanOr(
      candidate.notifyHiddenWorkspaces,
      defaults.notifyHiddenWorkspaces
    ),
    dockUnreadBadge: booleanOr(candidate.dockUnreadBadge, defaults.dockUnreadBadge)
  }
}

function normalizeMutedNotificationSourceIds(
  raw: unknown
): NotificationSettings['mutedNotificationSourceIds'] {
  const strings = Array.isArray(raw)
    ? raw.filter((value): value is string => typeof value === 'string')
    : null
  return normalizeVisibleExecutionHostIds(strings) ?? []
}

function sameNotificationSettingValue(raw: unknown, normalized: unknown): boolean {
  if (Array.isArray(normalized)) {
    return (
      Array.isArray(raw) &&
      raw.length === normalized.length &&
      raw.every((value, index) => value === normalized[index])
    )
  }
  return raw === normalized
}

/** Persist repairs so they do not repeat on launch; an absent block is not a repair. */
export function persistedNotificationSettingsRepaired(
  value: unknown,
  normalized: NotificationSettings
): boolean {
  if (value === undefined) {
    return false
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return true
  }
  const raw = value as Record<string, unknown>
  return Object.entries(normalized).some(
    ([key, normalizedValue]) =>
      // Why: a missing Dock flag reads as off; writing it alone is not worth an upgrade-time profile save.
      !(key === 'dockUnreadBadge' && raw[key] === undefined) &&
      !sameNotificationSettingValue(raw[key], normalizedValue)
  )
}

// Read the retired on-disk flag only for inline-agent migration.
export function readDeprecatedExperimentFlag(parsed: PersistedState | undefined): boolean {
  return (
    (parsed?.settings as { experimentalAgentDashboard?: boolean } | undefined)
      ?.experimentalAgentDashboard === true
  )
}

export function readLegacySidekickFlag(parsed: PersistedState | undefined): boolean | undefined {
  return (parsed?.settings as { experimentalSidekick?: boolean } | undefined)?.experimentalSidekick
}
