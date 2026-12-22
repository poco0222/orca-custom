import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgentEnabled } from '../../../../../shared/agent-launch/catalog/tui-agent-selection'
import type {
  AntigravityAccountUsage,
  ProviderRateLimits,
  RateLimitState
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { hasUsageData } from '../../../../../shared/agent-usage/display/usage-provider-windows'

export type UsageProviderSettings = Pick<
  GlobalSettings,
  'codexManagedAccounts' | 'claudeManagedAccounts' | 'geminiCliOAuthEnabled'
> & {
  // Why: Grok sign-in lives on disk, not in settings; main sets this each poll.
  grokAuthConfigured: boolean
  deepseekApiKeyConfigured?: boolean
  // Derived in the status bar from PATH detection, saved accounts, or remote sign-out status.
  antigravityConfigured?: boolean
}

type UsageProviderSnapshots = {
  claude: ProviderRateLimits | null | undefined
  codex: ProviderRateLimits | null | undefined
  gemini: ProviderRateLimits | null | undefined
  grok: ProviderRateLimits | null | undefined
  antigravity?: ProviderRateLimits | null
  deepseek?: ProviderRateLimits | null
}

type UsageProviderId = ProviderRateLimits['provider']

// Saved layouts, credentials and older hosts can still report providers this build removed.
const REMOVED_USAGE_PROVIDERS: ReadonlySet<string> = new Set<UsageProviderId>([
  'opencode-go',
  'kimi',
  'minimax',
  'cursor',
  'copilot',
  'zcode',
  'muse'
])

export function isRemovedUsageProvider(id: string): boolean {
  return REMOVED_USAGE_PROVIDERS.has(id)
}

function isProviderSnapshotPending(provider: ProviderRateLimits | null | undefined): boolean {
  return provider == null || (provider.status === 'fetching' && !hasUsageData(provider))
}

// Hide unavailable/unproven snapshots; retain configured providers through transient errors to avoid flicker.
export function isProviderConfigured(
  provider: ProviderRateLimits | null | undefined
): provider is ProviderRateLimits {
  // Older main processes may omit newer provider keys during HMR.
  if (provider == null || isRemovedUsageProvider(provider.provider)) {
    return false
  }
  // An API-key login with tracking on has today's spend to show in place of plan windows; chats
  // billing Google Cloud have that source to show.
  if (provider.status === 'unavailable') {
    return Boolean(provider.apiSpend || provider.usageMetadata?.chatBilledMethod)
  }
  // A refresh keeps the settled spend, which stays visible while it runs.
  if (provider.status === 'fetching' && !hasUsageData(provider) && !provider.apiSpend) {
    return false
  }
  return true
}

export function hasUsageProviderSettings(
  settings: Partial<UsageProviderSettings> | null | undefined
): boolean {
  return Boolean(
    (settings?.codexManagedAccounts?.length ?? 0) > 0 ||
    (settings?.claudeManagedAccounts?.length ?? 0) > 0 ||
    settings?.geminiCliOAuthEnabled === true ||
    settings?.grokAuthConfigured === true ||
    settings?.deepseekApiKeyConfigured === true ||
    settings?.antigravityConfigured === true
  )
}

export function hasUsageProviderSettingsForProvider(
  providerId: UsageProviderId,
  settings: Partial<UsageProviderSettings> | null | undefined
): boolean {
  if (!settings) {
    return false
  }
  if (providerId === 'claude') {
    return (settings.claudeManagedAccounts?.length ?? 0) > 0
  }
  if (providerId === 'codex') {
    return (settings.codexManagedAccounts?.length ?? 0) > 0
  }
  if (providerId === 'gemini') {
    return settings.geminiCliOAuthEnabled === true
  }
  if (providerId === 'grok') {
    return settings.grokAuthConfigured === true
  }
  if (providerId === 'deepseek') {
    return settings.deepseekApiKeyConfigured === true
  }
  if (providerId === 'antigravity') {
    return settings.antigravityConfigured === true
  }
  return false
}

export function createPendingProviderSnapshot(providerId: UsageProviderId): ProviderRateLimits {
  return {
    provider: providerId,
    session: null,
    weekly: null,
    // Bucket-backed providers need bucket-shaped pending skeletons to avoid layout changes on their first reading.
    ...(providerId === 'gemini' ? { buckets: [] } : {}),
    updatedAt: 0,
    error: null,
    status: 'fetching'
  }
}

export function isAntigravityUsageConfigured(options: {
  remoteOwned: boolean
  isWslOwner: boolean
  detectedAgentIds: readonly TuiAgent[] | null
  disabledTuiAgents: readonly TuiAgent[] | undefined
  antigravity: ProviderRateLimits | null | undefined
  antigravityAccounts: readonly AntigravityAccountUsage[] | undefined
}): boolean {
  const hasAccounts = (options.antigravityAccounts?.length ?? 0) > 0
  // Chats can bill a key or gcloud with no Google account saved at all.
  const chatsBilled = Boolean(options.antigravity?.usageMetadata?.chatBilledMethod)
  if (options.remoteOwned && !options.isWslOwner) {
    // Remote hosts publish providerDisabledUsageSnapshot (unavailable, updatedAt 0, no error/metadata) when disabled.
    const remoteDisabled =
      options.antigravity?.status === 'unavailable' &&
      options.antigravity.updatedAt === 0 &&
      options.antigravity.error === null &&
      options.antigravity.usageMetadata === undefined
    if (remoteDisabled) {
      return false
    }
    return (
      hasAccounts ||
      chatsBilled ||
      options.antigravity?.usageMetadata?.failureKind === 'missing-credentials'
    )
  }
  if (!isTuiAgentEnabled('antigravity', options.disabledTuiAgents)) {
    return false
  }
  if (options.isWslOwner) {
    return hasAccounts
  }
  // If the displayed runtime proved agy is missing, do not let another runtime's PATH detection override it.
  if (options.antigravity?.usageMetadata?.failureKind === 'cli-unavailable' && !hasAccounts) {
    return false
  }
  return options.detectedAgentIds?.includes('antigravity') === true || hasAccounts || chatsBilled
}

export function buildStatusBarUsageSettings(options: {
  rateLimits: RateLimitState
  settings: GlobalSettings | null | undefined
  remoteOwned: boolean
  isWslOwner: boolean
  detectedAgentIds: readonly TuiAgent[] | null
}): Partial<UsageProviderSettings> {
  const { rateLimits, settings, remoteOwned } = options
  // Use owner-specific durable setup flags; viewer credentials cannot establish remote configuration.
  return {
    ...(remoteOwned ? {} : settings),
    grokAuthConfigured: rateLimits.grokAuthConfigured,
    deepseekApiKeyConfigured: rateLimits.deepseekApiKeyConfigured,
    antigravityConfigured: isAntigravityUsageConfigured({
      remoteOwned,
      isWslOwner: options.isWslOwner,
      detectedAgentIds: options.detectedAgentIds,
      disabledTuiAgents: settings?.disabledTuiAgents,
      antigravity: rateLimits.antigravity,
      antigravityAccounts: rateLimits.antigravityAccounts
    })
  }
}

export function getVisibleUsageProvider(
  providerId: UsageProviderId,
  provider: ProviderRateLimits | null | undefined,
  settings: Partial<UsageProviderSettings> | null | undefined
): ProviderRateLimits | null {
  if (isProviderConfigured(provider)) {
    return provider
  }
  if (!hasUsageProviderSettingsForProvider(providerId, settings)) {
    return null
  }
  return provider ?? createPendingProviderSnapshot(providerId)
}

export function isUsageEmptyState(
  providers: UsageProviderSnapshots,
  settings: Partial<UsageProviderSettings> | null | undefined
): boolean {
  // Wait for settings hydration before offering setup that could contradict saved accounts.
  if (!settings) {
    return false
  }
  // System-default Claude/Codex have no saved account row; wait for snapshots before proposing setup.
  if (
    isProviderSnapshotPending(providers.claude) ||
    isProviderSnapshotPending(providers.codex) ||
    isProviderSnapshotPending(providers.gemini) ||
    isProviderSnapshotPending(providers.grok) ||
    (providers.antigravity !== undefined &&
      providers.antigravity !== null &&
      isProviderSnapshotPending(providers.antigravity)) ||
    (providers.deepseek !== undefined && isProviderSnapshotPending(providers.deepseek))
  ) {
    return false
  }
  return (
    !hasUsageProviderSettings(settings) &&
    !isProviderConfigured(providers.claude) &&
    !isProviderConfigured(providers.codex) &&
    !isProviderConfigured(providers.gemini) &&
    !isProviderConfigured(providers.grok) &&
    !isProviderConfigured(providers.antigravity) &&
    !isProviderConfigured(providers.deepseek)
  )
}

export function isAnyUsageProviderFetching(providers: UsageProviderSnapshots): boolean {
  return [
    providers.claude,
    providers.codex,
    providers.antigravity,
    providers.grok,
    providers.deepseek
  ].some((provider) => provider?.status === 'fetching')
}
