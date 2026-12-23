import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  emptyClaudeAccountsState,
  emptyCodexAccountsState
} from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import {
  useLocalClaudeRoster,
  useSelectedClaudeUsage
} from '@/runtime/provider-accounts/observations/isolated-claude-usage'
import type { ClaudeRateLimitAccountsState } from '../../../../../shared/agent-accounts/managed-account-types'
import type {
  ProviderRateLimits,
  RateLimitRuntimeTarget,
  RateLimitState
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { hostSystemDefaultUsageId } from '../../../../../shared/agent-accounts/host-system-default-usage'
import type { OwnerUsageRateLimits } from '../usage/use-owner-usage-rate-limits'
import { claudeReadingSlot } from './AccountUsageGauge'
import { pendingReading, selectedAccountReading } from './account-reading-ownership'
import { getOwnerAccountRows } from './owner-account-rows'
import {
  getClaudeAccountSettings,
  getCodexSwitcherSettings,
  type CodexSwitcherSettings
} from './provider-account-sync-key'
import {
  buildClaudeStatusSwitchGroups,
  getClaudeStatusRuntimeKey,
  normalizeClaudeStatusRuntimeTarget,
  resolveClaudeStatusAccountState,
  type ClaudeAccountSettings
} from './status-bar-claude-accounts'
import {
  buildCodexStatusSwitchGroups,
  codexReadingSlot,
  normalizeCodexStatusRuntimeTarget,
  resolveCodexStatusAccountState
} from './status-bar-codex-accounts'
import {
  claudeRowUsageId,
  getCodexStatusRuntimeKey,
  toCodexStatusRuntimeTarget,
  type CodexStatusRuntimeTarget
} from './status-bar-runtime-targets'

/** A WSL host's usage is its distro's, whatever runtime this desktop's own usage follows. */
function shownRuntimeTarget(
  ownerUsage: OwnerUsageRateLimits,
  usageTarget: RateLimitRuntimeTarget
): CodexStatusRuntimeTarget {
  const wslDistro = ownerUsage.owner?.wslHostDistro
  return wslDistro ? { runtime: 'wsl', wslDistro } : toCodexStatusRuntimeTarget(usageTarget)
}

const EMPTY_CLAUDE = emptyClaudeAccountsState()
const EMPTY_CODEX = emptyCodexAccountsState()

export function selectedClaudeReading(
  claude: ProviderRateLimits | null,
  ownerUsage: OwnerUsageRateLimits,
  settings: ClaudeAccountSettings | null,
  localRoster: ClaudeRateLimitAccountsState | null
): ProviderRateLimits | null {
  const { roster, rosterKnown, inactiveAccounts, usageTarget } = getOwnerAccountRows(
    'claude',
    ownerUsage,
    localRoster ?? EMPTY_CLAUDE,
    EMPTY_CLAUDE
  )
  const environmentId = ownerUsage.remoteOwner?.environmentId ?? null
  if (!claude || !rosterKnown || (environmentId === null && !settings && !localRoster)) {
    return claude
  }
  const state = resolveClaudeStatusAccountState(settings, roster, environmentId)
  const target = normalizeClaudeStatusRuntimeTarget(
    state,
    shownRuntimeTarget(ownerUsage, usageTarget)
  )
  const active = buildClaudeStatusSwitchGroups(state, target)
    .find((group) => group.key === getClaudeStatusRuntimeKey(target))
    ?.targets.find((entry) => entry.active)
  if (!active) {
    return claude
  }
  // Until the roster is read, System default may be the login this saved account runs on.
  const slot = claudeReadingSlot(
    environmentId === null && !localRoster ? { ...active, runsOnSystemDefault: true } : active
  )
  const usageId = claudeRowUsageId(active)
  const cached = inactiveAccounts.find((entry) => entry.accountId === usageId)?.rateLimits
  return selectedAccountReading(claude, slot, cached)
}

export function selectedCodexReading(
  codex: ProviderRateLimits | null,
  ownerUsage: OwnerUsageRateLimits,
  settings: CodexSwitcherSettings | null
): ProviderRateLimits | null {
  const { roster, rosterKnown, inactiveAccounts, usageTarget } = getOwnerAccountRows(
    'codex',
    ownerUsage,
    EMPTY_CODEX,
    EMPTY_CODEX
  )
  const environmentId = ownerUsage.remoteOwner?.environmentId ?? null
  if (!codex || !rosterKnown || (environmentId === null && !settings)) {
    return codex
  }
  const state = resolveCodexStatusAccountState(settings, roster, environmentId)
  const target = normalizeCodexStatusRuntimeTarget(
    state,
    shownRuntimeTarget(ownerUsage, usageTarget)
  )
  const active = buildCodexStatusSwitchGroups(state, target)
    .find((group) => group.key === getCodexStatusRuntimeKey(target))
    ?.targets.find((entry) => entry.active)
  if (!active) {
    return codex
  }
  const usageId = active.id ?? hostSystemDefaultUsageId('codex', active.runtimeTarget)
  const cached = inactiveAccounts.find((entry) => entry.accountId === usageId)?.rateLimits
  return selectedAccountReading(codex, codexReadingSlot(active), cached)
}

/** agy's own login is the selection, so only a reading left over from the previous login is replaced. */
export function selectedAntigravityReading(rateLimits: RateLimitState): ProviderRateLimits | null {
  const { antigravity, antigravityAccounts } = rateLimits
  const metadata = antigravity?.usageMetadata
  const active = antigravityAccounts?.find((account) => account.active)
  if (!antigravity || !active || !metadata?.account?.id || metadata.chatBilledMethod) {
    return antigravity
  }
  if (metadata.account.id === active.accountId) {
    return antigravity
  }
  const cached = active.rateLimits
  const cachedId = cached?.usageMetadata?.account?.id
  return cached && (!cachedId || cachedId === active.accountId)
    ? { ...cached, rateLimitResetCredits: null }
    : pendingReading(antigravity)
}

/** One answer per provider for the bar, the overview and the panels: the selected account's reading. */
export function useSelectedAccountReadings(
  ownerUsage: OwnerUsageRateLimits
): Pick<RateLimitState, 'claude' | 'codex' | 'antigravity'> {
  const { rateLimits, remoteOwner } = ownerUsage
  const claude = useSelectedClaudeUsage(rateLimits, remoteOwner !== null)
  const localRoster = useLocalClaudeRoster()
  const claudeSettings = useAppStoreKey('settings', getClaudeAccountSettings)
  const codexSettings = useAppStoreKey('settings', getCodexSwitcherSettings)
  return {
    claude: selectedClaudeReading(claude, ownerUsage, claudeSettings, localRoster),
    codex: selectedCodexReading(rateLimits.codex, ownerUsage, codexSettings),
    antigravity: selectedAntigravityReading(rateLimits)
  }
}
