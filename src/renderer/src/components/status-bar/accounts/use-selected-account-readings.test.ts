import { describe, expect, it } from 'vitest'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type {
  ProviderRateLimits,
  RateLimitState,
  UsageRateLimitMetadata
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type {
  ClaudeManagedAccountSummary,
  ClaudeRateLimitAccountsState,
  CodexRateLimitAccountsState
} from '../../../../../shared/agent-accounts/managed-account-types'
import type { OwnerUsageRateLimits } from '../usage/use-owner-usage-rate-limits'
import { pendingReading, selectedAccountReading } from './account-reading-ownership'
import {
  selectedAntigravityReading,
  selectedClaudeReading,
  selectedCodexReading
} from './use-selected-account-readings'

const NONE: CodexRateLimitAccountsState = { accounts: [], activeAccountId: null }

function reading(
  provider: ProviderRateLimits['provider'],
  usedPercent: number,
  usageMetadata?: UsageRateLimitMetadata,
  status: ProviderRateLimits['status'] = 'ok'
): ProviderRateLimits {
  return {
    provider,
    session: { usedPercent, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: null,
    updatedAt: 1,
    error: status === 'error' ? 'failed' : null,
    status,
    usageMetadata
  }
}

const host = (accountId: string | null) => ({
  accountId,
  runtime: 'host' as const,
  wslDistro: null
})

function claudeRoster(
  activeAccountId: string | null,
  extra: Partial<ClaudeManagedAccountSummary> = {}
): ClaudeRateLimitAccountsState {
  return {
    accounts: ['a', 'b'].map((id) => ({
      id,
      email: `${id}@example.com`,
      authMethod: 'subscription-oauth' as const,
      createdAt: 1,
      updatedAt: 1,
      lastAuthenticatedAt: 1,
      ...extra
    })),
    activeAccountId
  }
}

function usageOf(
  rateLimits: Partial<RateLimitState>,
  remote?: { claude: ClaudeRateLimitAccountsState; codex: CodexRateLimitAccountsState }
): OwnerUsageRateLimits {
  const state = createEmptyRateLimitState(rateLimits)
  return {
    owner: {
      target: remote ? { kind: 'environment', environmentId: 'm4' } : { kind: 'local' },
      wslHostDistro: null
    },
    rateLimits: state,
    accounts: remote ? { ...remote, rateLimits: state } : null,
    remoteOwner: remote ? { environmentId: 'm4', label: 'm4' } : null,
    refreshRemote: null
  }
}

describe('the selected account reading shown by the bar, overview and panel', () => {
  it('replaces a Claude reading of another account with the selected account cache', () => {
    const live = reading('claude', 86, { readingAccount: host('b') })
    const own = reading('claude', 12, { readingAccount: host('a') })
    const cache = { accountId: 'a', rateLimits: own, updatedAt: 1, isFetching: false }
    const roster = claudeRoster('a')
    expect(
      selectedClaudeReading(live, usageOf({ inactiveClaudeAccounts: [cache] }), null, roster)
        ?.session?.usedPercent
    ).toBe(12)
    expect(selectedClaudeReading(live, usageOf({}), null, roster)).toMatchObject({
      status: 'idle',
      session: null
    })
    // A cache entry that names someone else is no better than the live reading.
    expect(
      selectedClaudeReading(
        live,
        usageOf({ inactiveClaudeAccounts: [{ ...cache, rateLimits: live }] }),
        null,
        roster
      )?.session
    ).toBeNull()
  })

  it('keeps unstamped readings from older hosts, local or remote', () => {
    const live = reading('claude', 86)
    const codex = reading('codex', 72)
    const remote = usageOf(
      {},
      { claude: claudeRoster('a'), codex: { ...NONE, activeAccountId: 'x' } }
    )
    expect(selectedClaudeReading(live, usageOf({}), null, claudeRoster('a'))).toBe(live)
    expect(selectedClaudeReading(live, remote, null, null)).toBe(live)
    expect(selectedCodexReading(codex, remote, null)).toBe(codex)
  })

  it('accepts the System default reading only for an account that runs on it', () => {
    const live = reading('claude', 86, { readingAccount: host(null) })
    expect(
      selectedClaudeReading(
        live,
        usageOf({}),
        null,
        claudeRoster('a', { runsOnSystemDefault: true })
      )
    ).toBe(live)
    expect(selectedClaudeReading(live, usageOf({}), null, claudeRoster('a'))?.session).toBeNull()
  })

  it('checks a remote host reading against that host selection, not this desktop', () => {
    const live = reading('claude', 86, { readingAccount: host('b') })
    const remote = usageOf({}, { claude: claudeRoster('b'), codex: NONE })
    expect(selectedClaudeReading(live, remote, null, claudeRoster('a'))).toBe(live)
  })

  it('keeps the selected account failure but none of the windows another account left', () => {
    const live = reading(
      'codex',
      72,
      { readingAccount: host('y'), attemptedAccount: host(null) },
      'error'
    )
    const shown = selectedCodexReading(
      live,
      usageOf({}, { claude: claudeRoster(null), codex: NONE }),
      null
    )
    expect(shown).toMatchObject({ status: 'error', session: null })
  })

  it('replaces an Antigravity reading left over from the previous login', () => {
    const own = reading('antigravity', 9, { account: { id: 'g2', email: null } })
    const state = createEmptyRateLimitState({
      antigravity: reading('antigravity', 97, { account: { id: 'g1', email: null } }),
      antigravityAccounts: [
        { accountId: 'g2', email: null, active: true, selected: true, rateLimits: own }
      ]
    })
    expect(selectedAntigravityReading(state)?.session?.usedPercent).toBe(9)
    expect(
      selectedAntigravityReading({ ...state, antigravity: reading('antigravity', 97) })?.session
        ?.usedPercent
    ).toBe(97)
  })

  it('finds the System default cache after switching back to it, on both providers', () => {
    const cacheOf = (provider: 'claude' | 'codex', accountId: string, usedPercent: number) => ({
      accountId,
      rateLimits: reading(provider, usedPercent, { readingAccount: host(null) }),
      updatedAt: 1,
      isFetching: false
    })
    const usage = usageOf(
      {
        inactiveClaudeAccounts: [cacheOf('claude', 'claude-system-default', 21)],
        inactiveCodexAccounts: [cacheOf('codex', 'codex-system-default', 34)]
      },
      { claude: claudeRoster(null), codex: NONE }
    )
    const claude = reading('claude', 86, { readingAccount: host('b') })
    const codex = reading('codex', 72, { readingAccount: host('y') })
    expect(selectedClaudeReading(claude, usage, null, null)?.session?.usedPercent).toBe(21)
    expect(selectedCodexReading(codex, usage, null)?.session?.usedPercent).toBe(34)
  })

  it('never lets a pending placeholder hide the account cache, nor replaces a real unstamped reading', () => {
    const slot = { accountIds: ['a'], runtime: 'host' as const, wslDistro: null }
    const own = reading('codex', 12, { readingAccount: host('a') })
    const pending = pendingReading(reading('codex', 86, { readingAccount: host('b') }))
    expect(selectedAccountReading(pending, slot, own).session?.usedPercent).toBe(12)
    expect(selectedAccountReading(pending, slot).session).toBeNull()
    // The cache of another account stays out even then.
    const other = reading('codex', 55, { readingAccount: host('b') })
    expect(selectedAccountReading(pending, slot, other).session).toBeNull()
    const olderHost = reading('codex', 72)
    expect(selectedAccountReading(olderHost, slot, own)).toBe(olderHost)
    const olderFailure = { ...reading('codex', 0, undefined, 'error'), session: null }
    expect(selectedAccountReading(olderFailure, slot, own)).toBe(olderFailure)
  })
})
