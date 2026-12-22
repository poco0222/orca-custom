import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { nyClaudeHome, workSlot } from '../../../claude-accounts/runtime-auth/primary-claude'
import {
  parseClaudeOAuthCredentialsJson,
  readClaudeOAuthCredentials
} from './claude-oauth-credentials'

it('reads the stored access token expiry as epoch ms and ignores a null one', () => {
  const read = (expiresAt: number | null) =>
    parseClaudeOAuthCredentialsJson(
      JSON.stringify({
        claudeAiOauth: { accessToken: 'token', refreshToken: 'refresh', expiresAt }
      }),
      'credentials-file'
    ).accessTokenExpiresAt

  expect([read(1_795_000_000_000), read(null)]).toEqual([1_795_000_000_000, undefined])
})

it('marks cleared subscription records separately from empty credentials', () => {
  const clearedSubscription = parseClaudeOAuthCredentialsJson(
    JSON.stringify({
      claudeAiOauth: {
        accessToken: '',
        refreshToken: '',
        expiresAt: 0,
        subscriptionType: 'max',
        rateLimitTier: 'default_claude_max_20x'
      }
    }),
    'credentials-file'
  )
  const empty = parseClaudeOAuthCredentialsJson(JSON.stringify({}), 'credentials-file')
  expect(clearedSubscription.token).toBeNull()
  expect(clearedSubscription.hasSubscriptionRecord).toBe(true)
  expect(clearedSubscription.planType).toBe('max_20x')
  expect(empty.hasSubscriptionRecord).toBeUndefined()
})

vi.mock('../../../claude-accounts/runtime-auth/primary-claude', () => ({
  nyClaudeHome: vi.fn(),
  workSlot: vi.fn()
}))
vi.mock('../../../claude-accounts/runtime-auth/keychain', () => ({
  readActiveClaudeKeychainCredentialsStrict: async () =>
    JSON.stringify({ claudeAiOauth: { accessToken: 'token', subscriptionType: 'pro' } })
}))

it('updates only the matching isolated plan label after a Pro to Max upgrade', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'claude-plan-'))
  const read = (home: string) =>
    readClaudeOAuthCredentials({ keychainConfigDir: home, credentialsFileConfigDir: home })
  try {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin')
    vi.mocked(nyClaudeHome).mockReturnValue(dir)
    const oauthAccount = {
      organizationType: 'claude_max',
      organizationRateLimitTier: 'default_claude_max_5x'
    }
    await writeFile(join(dir, '.claude.json'), JSON.stringify({ oauthAccount }))
    expect(await read(dir)).toMatchObject({ planType: 'max_5x', token: 'token' })
    expect((await read(join(dir, 'work'))).planType).toBe('pro')
    vi.mocked(nyClaudeHome).mockReturnValue(undefined)
    expect((await read(dir)).planType).toBe('pro')
    vi.mocked(workSlot).mockReturnValue({ dir, launcher: 'test' })
    expect((await read(dir)).planType).toBe('max_5x')
    oauthAccount.organizationType = 'claude_pro'
    await writeFile(join(dir, '.claude.json'), JSON.stringify({ oauthAccount }))
    expect((await read(dir)).planType).toBe('pro')
    await writeFile(join(dir, '.claude.json'), '{')
    expect((await read(dir)).planType).toBe('pro')
  } finally {
    vi.restoreAllMocks()
    await rm(dir, { recursive: true, force: true })
  }
})

it('keeps only signed-in mcpOAuth server identities and never their secrets', () => {
  const result = parseClaudeOAuthCredentialsJson(
    JSON.stringify({
      mcpOAuth: {
        'home-assistant|abc123': {
          serverName: 'home-assistant',
          serverUrl: 'https://ha.local/api/mcp',
          accessToken: 'secret-access-token',
          refreshToken: 'secret-refresh-token',
          clientId: 'secret-client-id',
          clientSecret: 'secret-client-secret'
        },
        'registered-only|def456': {
          serverName: 'registered-only',
          serverUrl: 'https://registered.example/mcp',
          accessToken: '',
          clientId: 'secret-dcr-client-id'
        },
        'malformed|000': ['secret-array-entry']
      }
    }),
    'credentials-file'
  )

  expect(result.mcpOAuthServers).toEqual([
    { name: 'home-assistant', url: 'https://ha.local/api/mcp' }
  ])
  expect(result.unavailable).toBeUndefined()
  expect(JSON.stringify(result)).not.toMatch(/secret-/)
})
