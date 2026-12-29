import type * as FsModule from 'node:fs'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const readFailure = vi.hoisted(() => ({ path: '', remaining: 0 }))
const diskFull = vi.hoisted(() => ({ on: false }))

// A full disk lets part of the bytes land, then fails the write.
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof FsModule>()
  const writeFileSync: typeof actual.writeFileSync = (file, data, options) => {
    if (diskFull.on && typeof data === 'string' && data.includes('[hooks]')) {
      actual.writeFileSync(file, data.slice(0, 16), options)
      throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' })
    }
    actual.writeFileSync(file, data, options)
  }
  const readFileSync = new Proxy(actual.readFileSync, {
    apply(target, receiver, args) {
      if (args[0] === readFailure.path && --readFailure.remaining === 0) {
        throw Object.assign(new Error('read failed'), { code: 'EIO' })
      }
      return Reflect.apply(target, receiver, args)
    }
  })
  return { ...actual, readFileSync, default: { ...actual, writeFileSync }, writeFileSync }
})

import { jcodeHookService } from './hook-service'

describe('jcode hook install', () => {
  let home = ''
  const env = { ...process.env }

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'orca-jcode-hooks-'))
    mkdirSync(join(home, '.jcode'))
    Object.assign(process.env, { HOME: home, USERPROFILE: home, JCODE_HOME: join(home, '.jcode') })
  })

  afterEach(() => {
    diskFull.on = false
    process.env = { ...env }
    rmSync(home, { recursive: true, force: true })
  })

  it('does not replace user settings when a second config read fails', () => {
    const path = join(home, '.jcode', 'config.toml')
    writeFileSync(path, 'theme = "mine"\n')
    Object.assign(readFailure, { path, remaining: 2 })
    expect(jcodeHookService.install().state).toBe('error')
    expect(readFileSync(path, 'utf8')).toBe('theme = "mine"\n')
  })

  it.each(['install', 'remove'] as const)('reports a read failure during %s', (action) => {
    const path = join(home, '.jcode', 'config.toml')
    writeFileSync(path, 'theme = "mine"\n')
    Object.assign(readFailure, { path, remaining: 1 })
    expect(jcodeHookService[action]().state).toBe('error')
    expect(readFileSync(path, 'utf8')).toBe('theme = "mine"\n')
  })

  it('can install into a missing config and remove just the managed entries', () => {
    const path = join(home, '.jcode', 'config.toml')
    expect(jcodeHookService.install().state).toBe('installed')
    writeFileSync(path, `theme = "mine"\n${readFileSync(path, 'utf8')}`)
    expect(jcodeHookService.remove().state).toBe('not_installed')
    expect(readFileSync(path, 'utf8')).toContain('theme = "mine"')
  })

  it('keeps the user config.toml whole when the rewrite fails partway', () => {
    const configPath = join(home, '.jcode', 'config.toml')
    const userConfig = '[provider]\napi_key = "sk-user"\n\n[hooks]\nturn_end = ["my-gate"]\n'
    writeFileSync(configPath, userConfig)
    diskFull.on = true

    expect(() => jcodeHookService.install()).toThrow('no space left on device')

    expect(readFileSync(configPath, 'utf-8')).toBe(userConfig)
    expect(readdirSync(join(home, '.jcode'))).toEqual(['config.toml'])
  })
})
