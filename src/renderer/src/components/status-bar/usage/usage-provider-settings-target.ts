import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'

export function getUsageProviderAccountsSectionId(
  provider: ProviderRateLimits['provider']
): string | null {
  switch (provider) {
    case 'claude':
      return 'accounts-claude'
    case 'codex':
      return 'accounts-codex'
    case 'gemini':
      return 'accounts-gemini'
    case 'grok':
      return 'accounts-grok'
    case 'antigravity':
      return 'accounts-antigravity'
    case 'deepseek':
      return 'accounts-deepseek'
    case 'opencode-go':
    case 'kimi':
    case 'minimax':
    case 'cursor':
    case 'copilot':
    case 'zcode':
    case 'muse':
      // Removed from this build, so no account settings exist to open.
      return null
  }
}

/** Whether a signed-out usage row is a Sign in shortcut to Settings instead of the provider's menu. */
export function usageRowSignInOpensSettings(
  provider: ProviderRateLimits['provider'],
  settings: Pick<GlobalSettings, 'activeRuntimeEnvironmentId' | 'claudeManagedAccounts'> | null
): boolean {
  if (getUsageProviderAccountsSectionId(provider) === null) {
    return false
  }
  // Saved local Claude accounts offer inline sign-in; remote rosters are absent from local settings and keep the shortcut.
  return !(
    provider === 'claude' &&
    !settings?.activeRuntimeEnvironmentId?.trim() &&
    (settings?.claudeManagedAccounts?.length ?? 0) > 0
  )
}
