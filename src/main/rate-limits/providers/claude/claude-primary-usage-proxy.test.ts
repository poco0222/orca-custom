import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import type * as OS from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { electronHttpClient } from '../../../host/electron-http-client'
import { setMainHttpClient } from '../../../network/http-client'
import { fetchActiveClaudeRateLimits } from './claude-active-usage-fetch'
import { fetchInactiveClaudeAccountUsage } from './claude-managed-account-usage'
import { claimClaudeResetGrant } from './claude-reset-grant-client'
import { claudeUsageAccount } from './claude-primary-usage-proxy'
import { fetchClaudeResetGrants } from './claude-reset-grants'

const fixture = vi.hoisted(() => ({
  home: '',
  primary: '',
  port: 19000,
  direct: vi.fn(),
  send: vi.fn<(request: Request) => Promise<Response>>(),
  resolve: vi.fn<() => Promise<string>>()
}))
vi.mock('../../../../shared/custom-build', () => ({ CUSTOM_BUILD: true }))
vi.mock('node:os', async (load) => {
  const os = await load<typeof OS>()
  return { ...os, userInfo: () => ({ ...os.userInfo(), homedir: fixture.home }) }
})
vi.mock('electron', () => ({
  session: {
    get defaultSession() {
      return fixture.direct()
    },
    fromPartition: () => ({
      setProxy: async (config: unknown) => {
        if (
          JSON.stringify(config) !==
          JSON.stringify({ mode: 'fixed_servers', proxyRules: `http://127.0.0.1:${fixture.port}` })
        ) {
          throw new Error('unexpected proxy')
        }
      },
      resolveProxy: fixture.resolve,
      fetch: fixture.direct
    })
  }
}))
vi.mock('../../../host/electron-client-request-fetch', () => ({
  fetchWithElectronClientRequest: fixture.send
}))
vi.mock('./claude-oauth-credentials', () => ({
  resolveClaudeOAuthCredentialReadOptions: (auth?: { configDir: string }) => auth?.configDir,
  readClaudeOAuthCredentials: async (dir: string) => ({
    token: dir === fixture.primary ? 'primary' : 'independent',
    source: 'scoped-keychain'
  })
}))
vi.mock('./claude-copied-system-default', () => ({
  findCopiedSystemDefaultMismatch: async () => null
}))
vi.mock('../../../claude-accounts/profiles/routing/claude-profile-installed-router', () => ({
  getClaudeProfileRouter: () => ({
    accountUsagePreparation: () => auth(join(fixture.home, 'other'), 'profile:other')
  })
}))
vi.mock('../../../codex-cli/command', () => ({ resolveClaudeCommandAsync: async () => 'fixture' }))
vi.mock('../../../claude/cli-capabilities/claude-hook-event-versions', () => ({
  probeRecentClaudeCliVersion: async () => '2.1.337'
}))

function auth(dir = fixture.primary, provenance = 'system') {
  return {
    configDir: dir,
    envPatch: { CLAUDE_CONFIG_DIR: dir },
    provenance,
    runtime: 'host' as const
  }
}

function read() {
  return fetchActiveClaudeRateLimits({ authPreparation: auth(), includeResetGrants: false })
}

function claim(shouldAbortBeforeSend?: () => boolean) {
  return claimClaudeResetGrant({
    token: 'fixture',
    organizationUuid: 'org-1',
    grantId: 'g_1',
    requestId: 'req-1',
    cliVersion: '2.1.337',
    account: claudeUsageAccount(auth()),
    shouldAbortBeforeSend
  })
}

describe.skipIf(process.platform !== 'darwin')('Custom Claude usage isolation', () => {
  const now = Date.parse('2026-12-08T00:00:00Z')
  let tool: string
  beforeEach(() => {
    fixture.home = realpathSync(mkdtempSync(join(tmpdir(), 'usage-gate-')))
    fixture.primary = join(fixture.home, 'primary')
    mkdirSync(fixture.primary, { mode: 0o700 })
    fixture.port++
    const launcher = join(fixture.home, 'fixture-launcher')
    tool = join(fixture.home, 'claude-env-ny')
    writeFileSync(launcher, '', { mode: 0o700 })
    writeFileSync(
      tool,
      `#!/usr/bin/python3 -I
import os, sys, json
assert sys.argv[1:] == ['usage-proxy'] and 'HTTPS_PROXY' not in os.environ
with open('checks','a') as f: f.write('1')
print(json.dumps({'port': ${fixture.port}, 'configDir': os.path.join(os.environ['HOME'],'primary')}))
`,
      { mode: 0o700 }
    )
    Reflect.set(process, 'orcaCustomClaudeDir', fixture.primary)
    Reflect.set(process, 'orcaCustomClaudeLauncher', launcher)
    vi.stubEnv('HTTPS_PROXY', 'http://untrusted.invalid')
    vi.stubEnv('NO_PROXY', '*')
    fixture.resolve.mockResolvedValue(`PROXY 127.0.0.1:${fixture.port}`)
    fixture.send.mockImplementation(async (r) =>
      Response.json(
        r.method === 'POST'
          ? { result: 'reset' }
          : r.url.includes('?')
            ? { cedar_ember: { eligible: false } }
            : { five_hour: { utilization: 12 } }
      )
    )
    setMainHttpClient(electronHttpClient)
  })
  it('requires a Work-only grant for the exact Work reading', async () => {
    const dir = join(fixture.home, 'work')
    const launcher = join(fixture.home, 'work-entry')
    mkdirSync(dir, { mode: 0o700 })
    writeFileSync(launcher, '', { mode: 0o700 })
    const grant = join(fixture.home, 'claude-env')
    const work = {
      ...auth(dir, 'profile:orca-custom-work'),
      readingAccount: { accountId: 'orca-custom-work', runtime: 'host' as const, wslDistro: null }
    }
    const query = () =>
      fetchActiveClaudeRateLimits({ authPreparation: work, includeResetGrants: false })
    Reflect.set(process, 'orcaCustomClaudeWork', { dir, launcher })
    try {
      expect(claudeUsageAccount({ ...work, configDir: fixture.primary })).toBeUndefined()
      writeFileSync(grant, readFileSync(tool, 'utf8'), { mode: 0o700 })
      expect((await query()).status).toBe('error')
      writeFileSync(grant, readFileSync(tool, 'utf8').replace("'primary'", "'work'"))
      const result = await query()
      expect(result.status).toBe('ok')
      expect(result.usageMetadata?.readingAccount).toEqual(work.readingAccount)
    } finally {
      Reflect.deleteProperty(process, 'orcaCustomClaudeWork')
    }
  })
  afterEach(() => {
    vi.useRealTimers()
    setMainHttpClient(null)
    Reflect.deleteProperty(process, 'orcaCustomClaudeDir')
    Reflect.deleteProperty(process, 'orcaCustomClaudeLauncher')
    rmSync(fixture.home, { recursive: true, force: true })
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    expect(fixture.direct).not.toHaveBeenCalled()
    vi.clearAllMocks()
  })

  it('shares a check for the two reads only and preserves inactive login ownership', async () => {
    const result = await fetchActiveClaudeRateLimits({ authPreparation: auth() })
    expect(result.session?.usedPercent).toBe(12)
    expect(await claim()).toBe('reset')
    expect((await fetchInactiveClaudeAccountUsage({ id: 'other' })).status).toBe('ok')
    expect(
      fixture.send.mock.calls.map(([r]) => [r.method, r.redirect, r.headers.get('authorization')])
    ).toEqual([
      ['GET', 'manual', 'Bearer primary'],
      ['GET', 'manual', 'Bearer primary'],
      ['POST', 'manual', 'Bearer fixture'],
      ['GET', 'manual', 'Bearer independent']
    ])
    expect(readFileSync(join(fixture.home, 'checks'), 'utf8')).toBe('111')
  })

  it('blocks every endpoint if the gate fails or returns contradictory output', async () => {
    for (const code of [
      'raise SystemExit(1)',
      'print("secret")',
      'print(\'{"port":123,"configDir":"wrong"}\')',
      `print('{"port":65536,"configDir":"${fixture.primary}"}')`
    ]) {
      writeFileSync(tool, `#!/usr/bin/python3 -I\n${code}`)
      expect((await read()).status).toBe('error')
    }
    expect(
      await fetchClaudeResetGrants('fixture', undefined, claudeUsageAccount(auth()), '2.1.337')
    ).toBeNull()
    expect(await claim()).toBe('failed')
    expect(fixture.send).not.toHaveBeenCalled()
  })

  it('rejects missing or inconsistent routing, unsafe tools and absent proxy support', async () => {
    for (const authPreparation of [
      undefined,
      auth('/wrong'),
      { ...auth(), runtime: 'wsl' as const },
      { ...auth(), envPatch: {} }
    ]) {
      expect(
        (await fetchActiveClaudeRateLimits({ authPreparation, includeResetGrants: false })).status
      ).toBe('error')
    }
    chmodSync(tool, 0o722)
    expect((await read()).status).toBe('error')
    chmodSync(tool, 0o700)
    setMainHttpClient({ fetch: fixture.direct, proxySession: () => null })
    expect((await read()).status).toBe('error')
    Reflect.deleteProperty(process, 'orcaCustomClaudeLauncher')
    setMainHttpClient(electronHttpClient)
    expect((await read()).status).toBe('error')
    expect(fixture.send).not.toHaveBeenCalled()
  })

  it('guards the last send after session setup and stops on bypass, abort or account change', async () => {
    let stale = false
    fixture.resolve.mockImplementationOnce(async () => {
      stale = true
      return `PROXY 127.0.0.1:${fixture.port}`
    })
    expect(await claim(() => stale)).toBe('staleOffer')
    const abort = new AbortController()
    fixture.resolve.mockImplementationOnce(async () => {
      abort.abort()
      return `PROXY 127.0.0.1:${fixture.port}`
    })
    expect(
      (await fetchActiveClaudeRateLimits({ authPreparation: auth(), signal: abort.signal })).status
    ).toBe('error')
    fixture.resolve.mockResolvedValueOnce('DIRECT')
    expect((await read()).status).toBe('error')
    expect(fixture.send).not.toHaveBeenCalled()
  })

  it('never retries a dispatched claim or exposes transport details', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    fixture.send.mockRejectedValue(new Error('secret'))
    expect(await claim()).toBe('unconfirmed')
    const result = await read()
    expect(result.usageMetadata?.failureKind).toBe('network')
    expect(JSON.stringify([result, warn.mock.calls])).not.toContain('secret')
    expect(fixture.send).toHaveBeenCalledTimes(2)
  })

  it('keeps account restrictions distinct from ordinary 429s without exposing the response', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now })
    for (const [message, expected] of [
      ['Your account has been placed on hold', 'Claude account is on hold.'],
      ['Your account is temporarily suspended', 'Claude account is suspended.'],
      ['Your account is not suspended', 'Claude usage is rate limited right now.'],
      ['Too many requests', 'Claude usage is rate limited right now.']
    ]) {
      fixture.send.mockResolvedValueOnce(
        Response.json(
          { error: { message: `${message}: secret@example.test` } },
          { status: 429, headers: { 'retry-after': '60' } }
        )
      )
      const result = await read()
      expect(result.error).toBe(expected)
      expect(result.usageMetadata?.failureKind).toBe('rate-limited')
      expect(result.usageMetadata?.retryAtMs).toBe(now + 60_000)
      expect(JSON.stringify(result)).not.toContain('secret')
    }
  })

  it('preserves 429 delay and auth classification without forwarding raw errors or redirects', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now })
    for (const [status, kind] of [
      [429, 'rate-limited'],
      [403, 'missing-scope']
    ] as const) {
      fixture.send.mockResolvedValueOnce(
        Response.json(
          { error: { message: 'user:profile secret' } },
          { status, headers: { 'retry-after': '60' } }
        )
      )
      const result = await read()
      expect(result.usageMetadata?.failureKind).toBe(kind)
      expect(JSON.stringify(result)).not.toContain('secret')
      if (status === 429) {
        expect(result.usageMetadata?.retryAtMs).toBe(now + 60_000)
      }
    }
    fixture.send.mockResolvedValueOnce(Response.redirect('https://untrusted.invalid'))
    expect((await read()).status).toBe('error')
    expect((await read()).status).toBe('error')
    expect(fixture.send).toHaveBeenCalledTimes(3)
  })
})
