import type { RateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { matchesSettingsSearch } from '../search/settings-search'
import { SettingsSearchScope } from '../section-layout/settings-section-search-context'
import {
  getAccountsDeepSeekBalanceRowSearchEntry,
  getAccountsDeepSeekSearchEntries
} from './accounts-deepseek-search'
import { DeepSeekAccountsSection } from './usage/DeepSeekAccountsSection'
import type { UsageCredentialHost } from './usage/usage-credential-host'

const getAccountsDeepSeekBalanceChildEntries = createLocalizedCatalog(() => [
  getAccountsDeepSeekBalanceRowSearchEntry()
])

export function renderAccountsUsageSections(options: {
  searchQuery: string
  accountOwnerKey: string
  usageCredentialHost: UsageCredentialHost
  /** Whether the remote label is the environment's real name, not the prose fallback. */
  usageCredentialHostNamed: boolean
  deepSeekRateLimits: RateLimitState['deepseek']
}): (React.JSX.Element | null)[] {
  const {
    searchQuery,
    accountOwnerKey,
    usageCredentialHost,
    usageCredentialHostNamed,
    deepSeekRateLimits
  } = options

  return [
    matchesSettingsSearch(searchQuery, [
      ...getAccountsDeepSeekSearchEntries(),
      getAccountsDeepSeekBalanceRowSearchEntry()
    ]) ? (
      <SettingsSearchScope
        key={`deepseek:${accountOwnerKey}`}
        entries={getAccountsDeepSeekSearchEntries()}
        childEntries={getAccountsDeepSeekBalanceChildEntries()}
      >
        <DeepSeekAccountsSection
          host={usageCredentialHost}
          hostNamed={usageCredentialHostNamed}
          deepseekRateLimits={deepSeekRateLimits}
        />
      </SettingsSearchScope>
    ) : null
  ]
}
