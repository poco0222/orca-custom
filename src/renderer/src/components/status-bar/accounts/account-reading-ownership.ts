import type {
  ProviderRateLimits,
  UsageReadingAccount
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { hasUsageData } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import { claudeAccountDistroKey } from '../../../../../shared/claude-account-identity'
import { createPendingProviderSnapshot } from '../composition/status-bar-provider-visibility'

/** The account row a reading is about to be shown under. */
export type AccountReadingSlot = {
  /** Every id that names this login; null is System default. */
  accountIds: readonly (string | null | undefined)[]
  runtime: 'host' | 'wsl'
  wslDistro: string | null
}

function isSlotAccount(slot: AccountReadingSlot, account: UsageReadingAccount): boolean {
  return (
    account.runtime === slot.runtime &&
    // A row for the default distro accepts whichever distro answered.
    (slot.runtime === 'host' ||
      !slot.wslDistro ||
      claudeAccountDistroKey(account.wslDistro) === claudeAccountDistroKey(slot.wslDistro)) &&
    slot.accountIds.includes(account.accountId)
  )
}

/**
 * The part of a reading that belongs to `slot`, or null when it names another account.
 * A failure without a reading account keeps only its failure: nobody vouches for its windows.
 * Older hosts name no account at all, so their reading stays with the row they publish it for.
 */
export function readingForAccount(
  limits: ProviderRateLimits | null | undefined,
  slot: AccountReadingSlot
): ProviderRateLimits | null {
  if (!limits) {
    return null
  }
  const metadata = limits.usageMetadata
  const reading = metadata?.readingAccount
  if (reading && isSlotAccount(slot, reading)) {
    return limits
  }
  const attempted = metadata?.attemptedAccount ?? metadata?.authFailureAccount
  if (!attempted) {
    return reading ? null : limits
  }
  if (!isSlotAccount(slot, attempted)) {
    return null
  }
  return limits.status === 'ok'
    ? reading
      ? null
      : limits
    : {
        ...limits,
        session: null,
        weekly: null,
        fableWeekly: null,
        monthly: null,
        buckets: [],
        planType: null,
        extraUsage: null,
        prepaidBalance: null,
        rateLimitResetCredits: null
      }
}

/** A stand-in for a reading still to come. It names no account, so it would pass as an older host's. */
function isPlaceholder(limits: ProviderRateLimits): boolean {
  return (
    (limits.status === 'idle' || limits.status === 'fetching') &&
    limits.updatedAt === 0 &&
    !limits.error &&
    !limits.usageMetadata &&
    !hasUsageData(limits)
  )
}

/** The account's live reading, unless that is only a placeholder and its cache has one to show. */
export function liveOrCachedReading(
  live: ProviderRateLimits | null,
  cached: ProviderRateLimits | null
): ProviderRateLimits | null {
  return live && !(cached && isPlaceholder(live)) ? live : cached
}

/**
 * What stands for the selected account everywhere: its own part of the live reading, else its own
 * cached one, else a reading still to come. Why idle: `fetching` would block a manual refresh.
 */
export function selectedAccountReading(
  limits: ProviderRateLimits,
  slot: AccountReadingSlot,
  cached?: ProviderRateLimits | null
): ProviderRateLimits {
  const own = readingForAccount(limits, slot)
  const shown = liveOrCachedReading(own, readingForAccount(cached, slot))
  if (!shown) {
    return pendingReading(limits)
  }
  return shown === own
    ? own
    : {
        ...shown,
        status: limits.status === 'fetching' ? 'fetching' : shown.status,
        // Only the live reading vouches for resets still being there to spend.
        rateLimitResetCredits: null,
        claudeResetGrants: undefined
      }
}

/** The reading to come for the account a mismatched `limits` was replaced by. */
export function pendingReading(limits: ProviderRateLimits): ProviderRateLimits {
  return {
    ...createPendingProviderSnapshot(limits.provider),
    status: limits.status === 'fetching' ? 'fetching' : 'idle'
  }
}
