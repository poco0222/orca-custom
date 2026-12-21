// Guards #74836 (STA-31459): repeated shared-mirror bridge passes must not re-probe already-mirrored compressed rollouts per file.
import fs, { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import files from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { syncSystemCodexSessionsIntoManagedHomeIncrementally } from './codex-session-bridge'

const DAY_PARTS = ['2026', '05', '20'] as const

function rolloutFileName(index: number): string {
  const id = `0199a1b2-c3d4-7e5f-8a9b-${String(index).padStart(12, '0')}`
  return `rollout-2026-05-20T10-00-00-${id}.jsonl.zst`
}

function createHomes(): { root: string; systemHome: string } {
  const root = mkdtempSync(join(tmpdir(), 'orca-codex-bridge-perf-'))
  vi.stubEnv('ORCA_USER_DATA_PATH', join(root, 'user-data'))
  return { root, systemHome: join(root, 'system-codex-home') }
}

describe('codex session bridge compressed rollout pass', () => {
  const roots: string[] = []

  afterEach(() => {
    vi.unstubAllEnvs()
    for (const root of roots.splice(0)) {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it.each([50, 500])('bounds repeated probes for %i compressed rollouts', async (size) => {
    const homes = createHomes()
    roots.push(homes.root)
    const sourceDir = join(homes.systemHome, 'sessions', ...DAY_PARTS)
    mkdirSync(sourceDir, { recursive: true })
    for (let i = 0; i < size; i += 1) {
      writeFileSync(join(sourceDir, rolloutFileName(i)), `zst-${i}`)
    }
    const pass = () =>
      syncSystemCodexSessionsIntoManagedHomeIncrementally({ yieldMs: 0 }, homes.systemHome)
    expect(await pass()).toEqual({ scannedFiles: size, linkedFiles: size })
    const sync = [
      'existsSync',
      'statSync',
      'lstatSync',
      'accessSync',
      'readlinkSync',
      'readdirSync',
      'opendirSync',
      'readFileSync'
    ] as const
    const asyncOps = [
      'stat',
      'lstat',
      'access',
      'readlink',
      'readdir',
      'opendir',
      'readFile',
      'link',
      'symlink'
    ] as const
    const synchronous = sync.map((key) => vi.spyOn(fs, key))
    const probes = asyncOps.map((key) => vi.spyOn(files, key))
    syncBuiltinESMExports()
    try {
      const result = await pass()
      const counts = probes.map((spy) => spy.mock.calls.length)
      for (const spy of synchronous) {
        expect(spy).not.toHaveBeenCalled()
      }
      expect(result).toEqual({ scannedFiles: size, linkedFiles: 0 })
      const total = counts.reduce((sum, n) => sum + n, 0)
      expect(total).toBeGreaterThan(0)
      expect(total).toBeLessThanOrEqual(7)
    } finally {
      vi.restoreAllMocks()
      syncBuiltinESMExports()
    }
  })
})
