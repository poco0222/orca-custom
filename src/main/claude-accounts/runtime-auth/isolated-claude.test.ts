import { prepareClaudeTerminalEnv } from '../profiles/routing/claude-profile-installed-router'
import { withClaudeConfigDirEnv } from '../../claude/structured/launch/claude-config-dir-pin'
import { it, expect, vi } from 'vitest'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  WORK_ID,
  selectSlot,
  selectedClaudeHome,
  withDispatchSlot,
  inClaudeHome,
  primaryClaudeCommand,
  checkedClaudeSlot,
  assertClaudeMutable
} from './primary-claude'
import { hasClaudeSlotRoom } from '../../rate-limits/providers/claude/claude-slot-room'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'

it.skipIf(process.platform !== 'darwin')(
  'pins concurrent chats and dispatches to validated, independent launchers',
  async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'slot-')))
    const ny = join(root, 'ny'),
      work = join(root, 'work')
    const keys = ['orcaCustomClaudeDir', 'orcaCustomClaudeLauncher', 'orcaCustomClaudeWork']
    try {
      for (const dir of [ny, work]) {
        mkdirSync(dir, { mode: 0o700 })
        for (const file of ['entry', dir === ny ? 'claude-env-ny' : 'claude-env']) {
          writeFileSync(join(dir, file), '', { mode: 0o700 })
        }
      }
      Reflect.set(process, keys[0], ny)
      Reflect.set(process, keys[1], join(ny, 'entry'))
      Reflect.set(process, keys[2], { dir: work, launcher: join(work, 'entry') })
      expect(selectedClaudeHome()).toBe(ny)
      await selectSlot(WORK_ID)
      expect(selectedClaudeHome()).toBe(work)
      expect(withDispatchSlot(false, selectedClaudeHome)).toBe(ny)
      expect(() => assertClaudeMutable()).toThrow()
      const runs = [work, ny].map((dir) =>
        inClaudeHome(dir, async () => {
          await Promise.resolve()
          const command = primaryClaudeCommand('claude', {
            CLAUDE_CONFIG_DIR: 'wrong',
            ANTHROPIC_API_KEY: 'fixture'
          })
          expect(command?.binary).toBe(join(dir, 'entry'))
          expect(command?.env).toEqual({ CLAUDE_CONFIG_DIR: dir })
        })
      )
      await selectSlot(null)
      await Promise.all(runs)
      mkdirSync(join(work, 'projects'))
      const path = join(work, 'projects', 'turn.jsonl')
      const args = Object.freeze({ ORCA_CUSTOM_CLAUDE_TRANSCRIPT: path })
      await expect(prepareClaudeTerminalEnv(args, { runtime: 'host' }, true)).rejects.toThrow(
        'resume account unavailable'
      )
      writeFileSync(path, '')
      expect(await prepareClaudeTerminalEnv(args, { runtime: 'host' }, true)).toEqual({
        ORCA_CLAUDE_USER_CONFIG_DIR: work,
        ORCA_CLAUDE_LAUNCHER: join(work, 'entry')
      })
      expect(args.ORCA_CUSTOM_CLAUDE_TRANSCRIPT).toBe(path)
      await expect(
        prepareClaudeTerminalEnv({ ORCA_CUSTOM_CLAUDE_TRANSCRIPT: '' }, { runtime: 'host' }, true)
      ).rejects.toThrow('resume account unavailable')
      expect(withClaudeConfigDirEnv({ CLAUDE_CONFIG_DIR: ny }, work).CLAUDE_CONFIG_DIR).toBe(work)
      expect(() => withClaudeConfigDirEnv({}, root)).toThrow()
      expect(() => checkedClaudeSlot(root)).toThrow()
      rmSync(join(work, 'entry'))
      symlinkSync(join(ny, 'entry'), join(work, 'entry'))
      await expect(selectSlot(WORK_ID)).rejects.toThrow()
      expect(selectedClaudeHome()).toBe(ny)
    } finally {
      for (const key of keys) {
        Reflect.deleteProperty(process, key)
      }
      rmSync(root, { recursive: true, force: true })
    }
  }
)
it('rejects unknown, unattributed, expired or exhausted destinations', () => {
  const window = { usedPercent: 12, windowMinutes: 300, resetsAt: 900000, resetDescription: null }
  const reading: ProviderRateLimits = {
    provider: 'claude',
    status: 'ok',
    session: window,
    weekly: window,
    updatedAt: 1,
    error: null,
    usageMetadata: {
      source: 'oauth',
      readingAccount: { runtime: 'host', wslDistro: null, accountId: WORK_ID }
    }
  }
  expect(hasClaudeSlotRoom(reading, true, 2)).toBe(true)
  expect(hasClaudeSlotRoom(reading, false, 2)).toBe(false)
  expect(hasClaudeSlotRoom(reading, true, 300002)).toBe(false)
  expect(hasClaudeSlotRoom({ ...reading, weekly: null }, true, 2)).toBe(false)
  expect(
    hasClaudeSlotRoom({ ...reading, fableWeekly: { ...window, usedPercent: 100 } }, true, 2)
  ).toBe(false)
  expect(
    hasClaudeSlotRoom(
      { ...reading, usageMetadata: { ...reading.usageMetadata, retryAtMs: 20 } },
      true,
      2
    )
  ).toBe(false)
})

it('waits for the in-flight Work reading, refreshes expired windows and respects backoff', async () => {
  const { RateLimitService } = await import('../../rate-limits/service/rate-limit-service')
  const now = 1_800_000_000_000
  const window = {
    usedPercent: 15,
    windowMinutes: 300,
    resetsAt: now + 60000,
    resetDescription: null
  }
  const reading: ProviderRateLimits = {
    provider: 'claude',
    status: 'ok',
    session: window,
    weekly: window,
    updatedAt: now,
    error: null,
    usageMetadata: {
      source: 'oauth',
      readingAccount: { runtime: 'host', wslDistro: null, accountId: WORK_ID }
    }
  }
  class Fixture extends RateLimitService {
    calls = 0
    put(value: ProviderRateLimits) {
      this.inactiveClaudeCache.set(WORK_ID, value)
    }
    override async fetchInactiveClaudeAccountsOnOpen() {
      this.calls++
      this.put(reading)
    }
    pending(promise: Promise<void>) {
      this.inactiveClaudeActivePass = {
        promise,
        forced: false,
        generation: 0,
        nativeChatPreview: false,
        isAborted: () => false
      }
    }
    end() {
      this.inactiveClaudeActivePass = null
    }
  }
  const service = new Fixture()
  Reflect.set(process, 'orcaCustomClaudeWork', { dir: '/work', launcher: '/entry' })
  try {
    vi.useFakeTimers({ toFake: ['Date'], now })
    service.put({ ...reading, session: { ...window, resetsAt: now - 1 } })
    expect(await service.customClaudeRoom(true, true)).toBe(true)
    expect(service.calls).toBe(1)
    const done = Promise.withResolvers<void>()
    service.pending(done.promise)
    expect(await service.customClaudeRoom(true, false)).toBe(false)
    const waiting = service.customClaudeRoom(true, true)
    service.put({ ...reading, status: 'error', usageMetadata: { retryAtMs: now + 60000 } })
    service.end()
    done.resolve()
    expect(await waiting).toBe(false)
    expect(await service.customClaudeRoom(true, true)).toBe(false)
    expect(service.calls).toBe(1)
    service.put({ ...reading, status: 'error' })
    expect(await service.customClaudeRoom(true, true)).toBe(true)
    expect(service.calls).toBe(2)
  } finally {
    vi.useRealTimers()
    Reflect.deleteProperty(process, 'orcaCustomClaudeWork')
  }
})
