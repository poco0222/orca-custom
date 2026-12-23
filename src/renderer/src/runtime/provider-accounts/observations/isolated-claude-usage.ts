import { useEffect, useSyncExternalStore } from 'react'
import type { ClaudeRateLimitAccountsState } from '../../../../../shared/agent-accounts/managed-account-types'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'

const WORK_ID = 'orca-custom-work'
// This desktop's last Claude roster, whichever surface read it; null before the first read.
let localRoster: ClaudeRateLimitAccountsState | null = null
// Null when this desktop has no isolated NY/Work slots, or before its roster is read.
let workSelected: boolean | null = null
let selections = 0
const listeners = new Set<() => void>()

/** Records this desktop's NY/Work selection from a local Claude select reply. */
export function noteLocalClaudeSelection(state: ClaudeRateLimitAccountsState): void {
  selections += 1
  apply(state)
}

/** Why: a list read started before a selection can settle after the selection reply. */
export function localClaudeListReader(): (state: ClaudeRateLimitAccountsState) => void {
  const started = selections
  return (state) => {
    if (started === selections) {
      apply(state)
    }
  }
}

function apply(state: ClaudeRateLimitAccountsState): void {
  const next = state.accounts.some((account) => account.id === WORK_ID)
    ? state.activeAccountId === WORK_ID
    : null
  workSelected = next
  if (state !== localRoster) {
    localRoster = state
    listeners.forEach((listener) => listener())
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const readWorkSelected = (): boolean | null => workSelected
const readLocalRoster = (): ClaudeRateLimitAccountsState | null => localRoster

/** This desktop's Claude roster as last read, without starting a read of its own. */
export function useLocalClaudeRoster(): ClaudeRateLimitAccountsState | null {
  return useSyncExternalStore(subscribe, readLocalRoster, readLocalRoster)
}

/** Why: isolated mode keeps NY in `claude` and Work only in the inactive cache, so Work must never show NY's reading. */
function workReading(rateLimits: RateLimitState): ProviderRateLimits {
  const reading = rateLimits.inactiveClaudeAccounts.find(
    (account) => account.accountId === WORK_ID
  )?.rateLimits
  const readingAccountId = reading?.usageMetadata?.readingAccount?.accountId
  if (reading && (readingAccountId === undefined || readingAccountId === WORK_ID)) {
    return reading
  }
  return {
    provider: 'claude',
    session: null,
    weekly: null,
    updatedAt: 0,
    error: null,
    status: 'idle'
  }
}

/** The Claude reading the status bar shows for this desktop's selected account. */
export function useSelectedClaudeUsage(
  rateLimits: RateLimitState,
  remoteOwned: boolean
): ProviderRateLimits | null {
  const work = useSyncExternalStore(subscribe, readWorkSelected, readWorkSelected)
  useEffect(() => {
    if (!remoteOwned) {
      // Why deferred: a host without the accounts API must not break the bar.
      const note = localClaudeListReader()
      void Promise.resolve()
        .then(() => window.api.claudeAccounts.list())
        .then(note, () => undefined)
    }
  }, [remoteOwned])
  return !remoteOwned && work ? workReading(rateLimits) : rateLimits.claude
}
