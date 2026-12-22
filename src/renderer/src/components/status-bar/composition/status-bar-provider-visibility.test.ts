import { describe, expect, it } from 'vitest'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  isAntigravityStatusBarItemAvailable,
  isStatusBarItemAvailable
} from './status-bar-agent-gating'
import { needsUsageRefresh } from '../usage/usage-row-actions'
import {
  getVisibleUsageProvider,
  isAntigravityUsageConfigured,
  isProviderConfigured,
  isUsageEmptyState
} from './status-bar-provider-visibility'

const SIGNED_OUT_AGY: ProviderRateLimits = {
  provider: 'antigravity',
  session: null,
  weekly: null,
  updatedAt: 1,
  error: 'Antigravity usage is not available. Sign in with `agy` to report this account’s quota.',
  status: 'unavailable',
  usageMetadata: { source: 'cli', attemptedSources: ['cli'], failureKind: 'missing-credentials' }
}

const FETCHING_AGY: ProviderRateLimits = {
  provider: 'antigravity',
  session: null,
  weekly: null,
  updatedAt: 0,
  error: null,
  status: 'fetching'
}

const UNAVAILABLE = (provider: ProviderRateLimits['provider']): ProviderRateLimits => ({
  provider,
  session: null,
  weekly: null,
  updatedAt: 1,
  error: null,
  status: 'unavailable'
})

it('keeps the Grok refresh action reachable after a login read error but hides a signed-out CLI', () => {
  const settings = { grokAuthConfigured: false }
  const row = getVisibleUsageProvider(
    'grok',
    {
      ...UNAVAILABLE('grok'),
      status: 'error',
      error: 'Login unreadable',
      usageMetadata: { failureKind: 'keychain-unavailable' }
    },
    settings
  )
  expect(row && needsUsageRefresh(row, 0)).toBe(true)
  expect(getVisibleUsageProvider('grok', UNAVAILABLE('grok'), settings)).toBeNull()
})

it('hides providers this build removed even with a live reading and a saved toggle', () => {
  const session = { usedPercent: 12, windowMinutes: 300, resetsAt: null, resetDescription: null }
  for (const id of [
    'opencode-go',
    'kimi',
    'minimax',
    'cursor',
    'copilot',
    'zcode',
    'muse'
  ] as const) {
    expect(
      getVisibleUsageProvider(id, { ...UNAVAILABLE(id), session, status: 'ok' }, {})
    ).toBeNull()
    expect(isStatusBarItemAvailable(id, null)).toBe(false)
  }
  for (const id of ['claude', 'codex', 'gemini', 'antigravity', 'grok', 'deepseek'] as const) {
    expect(
      getVisibleUsageProvider(id, { ...UNAVAILABLE(id), session, status: 'ok' }, {})
    ).not.toBeNull()
    expect(isStatusBarItemAvailable(id, null)).toBe(true)
  }
})

describe('Antigravity status-bar visibility', () => {
  it('detects configured Antigravity across local, disabled, WSL, and remote hosts', () => {
    expect(
      isAntigravityUsageConfigured({
        remoteOwned: false,
        isWslOwner: false,
        detectedAgentIds: ['antigravity'],
        disabledTuiAgents: [],
        antigravity: SIGNED_OUT_AGY,
        antigravityAccounts: []
      })
    ).toBe(true)

    expect(
      isAntigravityUsageConfigured({
        remoteOwned: false,
        isWslOwner: false,
        detectedAgentIds: ['antigravity'],
        disabledTuiAgents: ['antigravity'],
        antigravity: SIGNED_OUT_AGY,
        antigravityAccounts: []
      })
    ).toBe(false)

    expect(
      isAntigravityUsageConfigured({
        remoteOwned: false,
        isWslOwner: false,
        detectedAgentIds: ['claude'],
        disabledTuiAgents: [],
        antigravity: SIGNED_OUT_AGY,
        antigravityAccounts: []
      })
    ).toBe(false)

    // WSL checks credentials before CLI presence, so missing-credentials alone must not show an uninstalled WSL agy.
    expect(
      isAntigravityUsageConfigured({
        remoteOwned: true,
        isWslOwner: true,
        detectedAgentIds: null,
        disabledTuiAgents: [],
        antigravity: SIGNED_OUT_AGY,
        antigravityAccounts: []
      })
    ).toBe(false)

    expect(
      isAntigravityUsageConfigured({
        remoteOwned: true,
        isWslOwner: false,
        detectedAgentIds: null,
        disabledTuiAgents: [],
        antigravity: SIGNED_OUT_AGY,
        antigravityAccounts: []
      })
    ).toBe(true)

    expect(
      isAntigravityUsageConfigured({
        remoteOwned: true,
        isWslOwner: false,
        detectedAgentIds: null,
        disabledTuiAgents: [],
        antigravity: { ...UNAVAILABLE('antigravity'), updatedAt: 0 },
        antigravityAccounts: [
          {
            accountId: 'acct-1',
            email: 'a@example.com',
            active: true,
            rateLimits: SIGNED_OUT_AGY
          }
        ]
      })
    ).toBe(false)

    expect(
      isAntigravityUsageConfigured({
        remoteOwned: true,
        isWslOwner: false,
        detectedAgentIds: null,
        disabledTuiAgents: [],
        antigravity: { ...FETCHING_AGY, usageMetadata: { failureKind: 'missing-credentials' } },
        antigravityAccounts: []
      })
    ).toBe(true)

    expect(
      isAntigravityUsageConfigured({
        remoteOwned: false,
        isWslOwner: false,
        detectedAgentIds: ['antigravity'],
        disabledTuiAgents: [],
        antigravity: {
          ...UNAVAILABLE('antigravity'),
          usageMetadata: { failureKind: 'cli-unavailable' }
        },
        antigravityAccounts: []
      })
    ).toBe(false)
  })

  it('shows Antigravity while chats bill Google Cloud, with no Google account saved', () => {
    const billed: ProviderRateLimits = {
      provider: 'antigravity',
      session: null,
      weekly: null,
      updatedAt: 1,
      error: null,
      status: 'unavailable',
      usageMetadata: { chatBilledMethod: 'gemini-api-key' }
    }
    for (const remoteOwned of [true, false]) {
      expect(
        isAntigravityUsageConfigured({
          remoteOwned,
          isWslOwner: false,
          detectedAgentIds: [],
          disabledTuiAgents: [],
          antigravity: billed,
          antigravityAccounts: []
        })
      ).toBe(true)
    }
    expect(isProviderConfigured(billed)).toBe(true)
  })

  it('keeps Antigravity item available during switch/sign-out when backed by saved accounts outside PATH', () => {
    expect(
      isAntigravityStatusBarItemAvailable(
        ['claude'],
        FETCHING_AGY,
        { runtime: 'host', wslDistro: null },
        true
      )
    ).toBe(true)
    expect(
      isAntigravityStatusBarItemAvailable(
        ['claude'],
        SIGNED_OUT_AGY,
        { runtime: 'host', wslDistro: null },
        true
      )
    ).toBe(true)
    expect(
      isAntigravityStatusBarItemAvailable(
        ['claude'],
        SIGNED_OUT_AGY,
        { runtime: 'host', wslDistro: null },
        false
      )
    ).toBe(false)
  })

  it('keeps Antigravity visible on sign-out, unread, and switch without empty CTA', () => {
    const settings = { antigravityConfigured: true }

    expect(getVisibleUsageProvider('antigravity', SIGNED_OUT_AGY, settings)).toBe(SIGNED_OUT_AGY)
    expect(getVisibleUsageProvider('antigravity', FETCHING_AGY, settings)).toBe(FETCHING_AGY)
    expect(getVisibleUsageProvider('antigravity', null, settings)?.status).toBe('fetching')
    expect(
      getVisibleUsageProvider('antigravity', SIGNED_OUT_AGY, { antigravityConfigured: false })
    ).toBeNull()

    expect(
      isUsageEmptyState(
        {
          claude: UNAVAILABLE('claude'),
          codex: UNAVAILABLE('codex'),
          gemini: UNAVAILABLE('gemini'),
          grok: UNAVAILABLE('grok'),
          antigravity: SIGNED_OUT_AGY,
          deepseek: UNAVAILABLE('deepseek')
        },
        settings
      )
    ).toBe(false)
  })
})
