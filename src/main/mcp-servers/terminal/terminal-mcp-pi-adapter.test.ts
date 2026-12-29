import type * as FsPromises from 'node:fs/promises'
import type * as Delivery from './terminal-mcp-delivery'
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onTestFinished, expect, it, vi } from 'vitest'
import { pi } from './terminal-mcp-pi-adapter'

const fault = vi.hoisted(() => ({ unreadable: '', create: '' }))
vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof FsPromises>()
  return {
    ...fs,
    readFile: new Proxy(fs.readFile, {
      apply(target, receiver, args) {
        if (args[0] === fault.unreadable) {
          return Promise.reject(Object.assign(new Error('read failed'), { code: 'EIO' }))
        }
        return Reflect.apply(target, receiver, args)
      }
    }),
    writeFile: new Proxy(fs.writeFile, {
      apply(target, receiver, args) {
        if (fault.create) {
          writeFileSync(fault.create, 'user')
          fault.create = ''
        }
        return Reflect.apply(target, receiver, args)
      }
    })
  }
})
vi.mock('./terminal-mcp-delivery', async (importOriginal) => ({
  ...(await importOriginal<typeof Delivery>()),
  cliRefusal: async () => null,
  launchTextFilePath: async () => '/mnt/c/pi.ts'
}))

it.each(['unreadable', 'create', 'directory', 'link', 'parallel', 'update', 'save', 'wsl'])(
  'protects Pi extensions during %s',
  async (scenario) => {
    const home = mkdtempSync(join(tmpdir(), 'orca-pi-'))
    onTestFinished(() => {
      fault.create = ''
      fault.unreadable = ''
      rmSync(home, { recursive: true, force: true })
    })
    const dir = join(home, 'extensions')
    mkdirSync(dir)
    const path = join(dir, 'orca-mcp-servers.ts')
    const deliver = () =>
      pi.deliver(
        {
          command: 'pi',
          servers: [],
          token: null,
          env: { ORCA_PI_SOURCE_AGENT_DIR: home },
          shell: 'posix',
          cwd: home,
          wsl: scenario === 'wsl' ? { distro: null } : undefined
        },
        'pi'
      )
    if (scenario === 'wsl') {
      expect(await deliver()).toMatchObject({
        delivered: true,
        command: expect.stringContaining('/mnt/c/pi.ts')
      })
      expect(lstatSync(path, { throwIfNoEntry: false })).toBeUndefined()
      return
    }
    if (scenario === 'save' || scenario === 'update') {
      writeFileSync(path, '// @orca-managed-pi-extension\n// old')
      if (scenario === 'update') {
        expect((await deliver()).delivered).toBe(true)
        expect(readFileSync(path, 'utf8')).toContain('ORCA_PI_MCP_SERVERS')
        return
      }
      fault.create = path
    }
    if (scenario === 'parallel') {
      expect((await Promise.all([deliver(), deliver()])).every((r) => r.delivered)).toBe(true)
      expect(readFileSync(path, 'utf8')).toContain('@orca-managed-pi-extension')
      return
    }
    if (scenario === 'link') {
      symlinkSync(join(home, 'missing'), path, process.platform === 'win32' ? 'junction' : 'file')
    }
    if (scenario === 'directory') {
      mkdirSync(path)
    }
    if (scenario === 'unreadable') {
      writeFileSync(path, 'user')
      fault.unreadable = path
    }
    if (scenario === 'create') {
      fault.create = path
    }
    expect((await deliver()).delivered).toBe(false)
    if (scenario === 'link') {
      expect(lstatSync(path).isSymbolicLink()).toBe(true)
    } else if (scenario === 'directory') {
      expect(lstatSync(path).isDirectory()).toBe(true)
    } else {
      expect(readFileSync(path, 'utf8')).toBe('user')
    }
  }
)
