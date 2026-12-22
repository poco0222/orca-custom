import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTestBot } from '../bots/bot.test-fixture'
import { defaultLarkCredentialStorePath } from './lark-credential-store'
import type { LarkHostService } from './lark-host-service'
import { installLarkHost } from './lark-host-install'

const requireFromHere = createRequire(import.meta.url)

describe('installLarkHost (zero startup cost when no Lark app is configured)', () => {
  const dirs: string[] = []

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('loads neither LarkHostService nor LarkWsClient and touches no state file when no record has a Lark app', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lark-idle-startup-'))
    dirs.push(dir)

    const loadService = vi.fn(async () => import('./lark-host-service'))
    const instances: unknown[] = []
    const bot = makeTestBot({ id: 'bot-scout', name: 'Scout' })

    const installed = installLarkHost({
      deps: {
        userDataPath: dir,
        getBots: () => [bot],
        seam: () => null,
        host: () => ({})
      },
      onInstance: (service) => instances.push(service),
      loadService
    })

    // Startup and reading state with zero configured apps must not load Lark modules or create files.
    expect(loadService).not.toHaveBeenCalled()
    expect(instances).toEqual([])
    expect(existsSync(join(dir, 'lark-state.json'))).toBe(false)
    expect(existsSync(join(dir, 'lark-state.sqlite'))).toBe(false)
    expect(Object.keys(requireFromHere.cache).some((id) => id.includes('lark-ws-client'))).toBe(
      false
    )

    installed.stop()
  })

  it('activates lazily at startup only when a configured Lark app exists', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lark-configured-startup-'))
    dirs.push(dir)

    const start = vi.fn(async () => undefined)
    const stop = vi.fn()
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub only implements lifecycle methods called by installLarkHost.
    const fakeService = { start, stop } as unknown as LarkHostService
    const FakeCtor = vi.fn(function () {
      return fakeService
    })
    const loadService = vi.fn(async () => ({
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: constructor stub returns fakeService for installLarkHost.
      LarkHostService: FakeCtor as unknown as new () => LarkHostService
    }))
    const instances: unknown[] = []
    const configuredBot = makeTestBot({
      id: 'bot-scout',
      name: 'Scout',
      larkApps: [{ appId: 'cli_a1b2c3d4e5f60001', region: 'feishu' }]
    })

    const installed = installLarkHost({
      deps: {
        userDataPath: dir,
        getBots: () => [configuredBot],
        seam: () => null,
        host: () => ({})
      },
      onInstance: (service) => instances.push(service),
      loadService
    })

    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1))
    expect(loadService).toHaveBeenCalledTimes(1)
    expect(instances).toEqual([fakeService])

    installed.stop()
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('activates startup when saved credentials exist even with empty bot.larkApps', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lark-cred-only-startup-'))
    dirs.push(dir)
    const credPath = defaultLarkCredentialStorePath(dir)
    mkdirSync(dirname(credPath), { recursive: true })
    writeFileSync(credPath, 'saved-credentials')

    const start = vi.fn(async () => undefined)
    const stop = vi.fn()
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only lifecycle methods are used.
    const fakeService = { start, stop } as unknown as LarkHostService
    const FakeCtor = vi.fn(function () {
      return fakeService
    })
    const loadService = vi.fn(async () => ({
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: constructor stub returns fakeService for installLarkHost.
      LarkHostService: FakeCtor as unknown as new () => LarkHostService
    }))
    const botWithoutLarkApps = makeTestBot({ id: 'bot-scout', name: 'Scout' })

    const installed = installLarkHost({
      deps: {
        userDataPath: dir,
        getBots: () => [botWithoutLarkApps],
        seam: () => null,
        host: () => ({})
      },
      onInstance: () => undefined,
      loadService
    })

    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1))
    expect(loadService).toHaveBeenCalledTimes(1)
    expect(start).toHaveBeenCalledTimes(1)

    installed.stop()
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('unpublishes a host whose startup failed so a later call can retry', async () => {
    let starts = 0
    const stops: number[] = []
    const { LarkHostService } = await import('./lark-host-service')
    class StubService extends LarkHostService {
      override async start(): Promise<void> {
        starts += 1
        if (starts === 1) {
          throw new Error('credential store unavailable')
        }
      }
      override stop(): void {
        stops.push(starts)
      }
    }
    const published: unknown[] = []
    const installed = installLarkHost({
      deps: {
        userDataPath: '/unused',
        credentialStore: undefined,
        getBots: () => [],
        seam: () => null,
        host: () => ({})
      },
      onInstance: (service) => published.push(service),
      isEnabled: () => true,
      loadService: async () => ({ LarkHostService: StubService })
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await installed.ensureStarted()).toEqual({
      status: 'failed',
      reason: 'host_start_failed'
    })
    expect(stops).toEqual([1])
    expect(published).toEqual([])
    const retried = await installed.ensureStarted()
    expect(retried.status).toBe('ready')
    if (retried.status === 'ready') {
      expect(retried.host).toBeInstanceOf(StubService)
      expect(published).toEqual([retried.host])
    }
    installed.stop()
  })
})
