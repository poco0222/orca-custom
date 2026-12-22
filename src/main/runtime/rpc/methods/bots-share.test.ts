import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { RpcContext } from '../core'
import { BOT_SHARE_METHODS } from './bots-share'

const state = vi.hoisted(() => ({
  cloud: { userId: 'owner', activeOrgId: 'org', cloudProfileId: 'cloud' },
  change: (): void => undefined,
  requests: [] as string[]
}))
vi.mock('../../../orca-profiles/profile-storage-paths', () => ({
  getProfileUserDataPath: () => '/fixture'
}))
vi.mock('../../../orca-profiles/profile-index-store', () => ({
  ensureActiveOrcaProfile: () => ({ profile: { id: 'local', cloud: state.cloud } })
}))
vi.mock('../../../orca-profiles/cloud-auth/profile-cloud-auth-config', () => ({
  getOrcaCloudAuthConfig: () => ({ configured: true, config: {} })
}))
vi.mock('../../../orca-profiles/cloud-session/profile-cloud-session-refresh', () => ({
  runWithFreshOrcaCloudSession: async (
    _config: unknown,
    _active: unknown,
    _path: string,
    operation: (session: { accessToken: string }) => Promise<unknown>
  ) => ({ status: 'ok', value: await operation({ accessToken: 'fixture' }) })
}))
vi.mock('../../../skills/cloud/skill-cloud-request', () => ({
  skillCloudRequest: async ({ path, method = 'GET' }: { path: string; method?: string }) => {
    state.requests.push(`${method} ${path}`)
    state.change()
    return {
      shares: [
        {
          id: 'named',
          name: 'bot-older',
          displayName: 'Planning',
          url: 'https://example.invalid/bots/share/named',
          packageId: 'other',
          canonical: true,
          createdAt: '2026-01-01'
        },
        {
          id: 'mine',
          name: 'bot-deleted',
          url: 'https://example.invalid/bots/share/mine',
          packageId: 'pkg',
          canonical: false,
          createdAt: '2026-01-01'
        }
      ]
    }
  }
}))

function context(extra: Partial<RpcContext> = {}): RpcContext {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the test runtime models a desktop with Bots disabled.
  return {
    runtime: {
      bots: {
        assertEnabled: () => {
          throw new Error('Bots disabled')
        }
      }
    },
    caller: { kind: 'desktop' },
    ...extra
  } as RpcContext
}

afterEach(() => {
  vi.unstubAllEnvs()
})

beforeEach(() => {
  vi.stubEnv('ORCA_CLOUD_AUTH_TOKEN', undefined)
  vi.stubEnv('ORCA_ARTIFACTS_API_URL', undefined)
  state.requests.length = 0
  state.cloud = { userId: 'owner', activeOrgId: 'org', cloudProfileId: 'cloud' }
  state.change = () => undefined
})

it('refuses non-owner transports before reading any account links', async () => {
  for (const ctx of [
    context({ caller: undefined }),
    context({ caller: { kind: 'local-cli' } }),
    context({ caller: { kind: 'paired-device', deviceId: 'remote' } }),
    context({ callerScope: { kind: 'bot-share', botId: 'bot', accountId: 'mate' } }),
    context({ plugin: { key: 'plugin', name: 'plugin' } })
  ]) {
    for (const method of BOT_SHARE_METHODS) {
      await expect(method.handler({ shareId: 'mine' }, ctx)).rejects.toThrow('local Orca window')
    }
  }
  expect(state.requests).toEqual([])
})

it('lists links with Bots disabled, using only names returned by the list', async () => {
  const status = BOT_SHARE_METHODS.find((method) => method.name === 'bots.share.status')!
  const result = await status.handler({}, context())
  expect(result).toMatchObject({
    status: 'ok',
    value: [
      { id: 'named', displayName: 'Planning' },
      { id: 'mine', canonical: false }
    ]
  })
  expect(result).not.toHaveProperty('value.1.displayName')
  expect(state.requests).toEqual(['GET /v1/bot-shares'])
})

it('stops only an owned link with Bots disabled and its bot deleted', async () => {
  const stop = BOT_SHARE_METHODS.find((method) => method.name === 'bots.share.stop')!
  expect(await stop.handler({ shareId: 'theirs' }, context())).toEqual({
    status: 'ok',
    value: false
  })
  expect(await stop.handler({ shareId: 'mine' }, context())).toEqual({ status: 'ok', value: true })
  expect(state.requests).toEqual([
    'GET /v1/bot-shares',
    'GET /v1/bot-shares',
    'DELETE /v1/bot-shares/mine'
  ])
})

it.each(['userId', 'activeOrgId', 'cloudProfileId'] as const)(
  'does not stop a link when %s changes during the ownership check',
  async (field) => {
    state.change = () => {
      state.cloud[field] = 'changed'
    }
    const stop = BOT_SHARE_METHODS.find((method) => method.name === 'bots.share.stop')!
    await expect(stop.handler({ shareId: 'mine' }, context())).rejects.toThrow('account changed')
    expect(state.requests).toEqual(['GET /v1/bot-shares'])
  }
)
