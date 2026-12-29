import { EventEmitter } from 'node:events'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getRemoteHostPlatform } from '../../remote-host/ssh-remote-platform'
import { uploadFileViaSystemSsh } from './system-ssh-file-binary-transfer'
import { SftpArgTranslationError } from './system-ssh-sftp-args'
import type * as SftpTransfer from './system-ssh-sftp-transfer'
import { runSftpBatch } from './system-ssh-sftp-transfer'
import { getWindowsRemoteWriteCapabilities } from './system-ssh-windows-write-capabilities'

vi.mock('node:fs/promises', { spy: true })
vi.mock('./system-ssh-sftp-transfer', async (original) => ({
  ...(await original<typeof SftpTransfer>()),
  runSftpBatch: vi.fn()
}))
const remote = vi.hoisted(() => ({ commands: 0, chunks: new Array<Buffer>() }))
vi.mock('../system-ssh-command', () => ({
  spawnSystemSshCommand: () => {
    remote.commands++
    const channel = Object.assign(new EventEmitter(), {
      stderr: new EventEmitter(),
      stdin: { end: (chunk: Buffer) => remote.chunks.push(chunk) }
    })
    queueMicrotask(() => channel.emit('close', 0))
    return channel
  }
}))

const real = await vi.importActual<typeof fs>('node:fs/promises')
const target = {
  id: 'test',
  host: 'example.invalid',
  label: 'test',
  username: 'test',
  port: 22,
  systemSshConnectionReuse: false
}
const hostPlatform = getRemoteHostPlatform('win32-x64')
let dir: string
let file: string
let afterStat: () => Promise<void>
const original = Buffer.alloc(1024 * 1024 + 7, 65)
original.write('trailer', original.length - 7)

beforeEach(async () => {
  vi.stubEnv('ORCA_SYSTEM_SFTP_PATH', 'synthetic-sftp')
  getWindowsRemoteWriteCapabilities(target).clear()
  remote.commands = 0
  remote.chunks = []
  dir = await real.mkdtemp(join(tmpdir(), 'upload-test-'))
  file = join(dir, 'input')
  await real.writeFile(file, original)
  afterStat = async () => {}
  vi.mocked(fs.open).mockImplementationOnce(async (...args) => {
    const handle = await real.open(...args)
    const stat = handle.stat.bind(handle)
    let first = true
    return Object.assign(handle, {
      stat: async () => {
        const result = await stat()
        if (first) {
          first = false
          await afterStat()
        }
        return result
      }
    })
  })
})

afterEach(async () => {
  vi.unstubAllEnvs()
  vi.resetAllMocks()
  await real.rm(dir, { recursive: true, force: true })
})

function upload(signal?: AbortSignal) {
  return uploadFileViaSystemSsh(target, file, 'C:/out.bin', { hostPlatform, signal })
}

it.each(process.platform === 'win32' ? ['file'] : ['file', 'symlink'])(
  'sends only the opened bytes after a path swap to a %s',
  async (replacement) => {
    afterStat = async () => {
      await real.rename(file, join(dir, 'moved'))
      const other = join(dir, 'other')
      await real.writeFile(other, 'private')
      await (replacement === 'file' ? real.rename(other, file) : real.symlink(other, file))
    }
    let snapshot = ''
    vi.mocked(runSftpBatch).mockImplementationOnce(async (_, commands) => {
      snapshot = /^put "([^"]+)"/.exec(commands.at(-1) ?? '')?.[1]?.replaceAll('\\\\', '\\') ?? ''
      expect((await real.readFile(snapshot)).equals(original)).toBe(true)
      if (process.platform !== 'win32') {
        expect((await real.stat(snapshot)).mode & 0o777).toBe(0o600)
        expect((await real.stat(dirname(snapshot))).mode & 0o077).toBe(0)
      }
    })
    await upload()
    expect(snapshot).not.toBe('')
    await expect(real.stat(dirname(snapshot))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await real.readFile(file, 'utf8')).toBe('private')
  }
)

it('rejects an equal-length in-place edit before any remote operation', async () => {
  afterStat = async () => {
    await real.writeFile(file, Buffer.alloc(original.length, 66))
    await real.utimes(file, 1, 1)
  }
  await expect(upload()).rejects.toThrow('File changed during upload')
  expect(remote.commands).toBe(0)
  expect(runSftpBatch).not.toHaveBeenCalled()
})

it('keeps local failures local and removes the partial snapshot', async () => {
  const failure = new Error('no space')
  let snapshot = ''
  vi.mocked(fs.writeFile).mockImplementationOnce(async (path) => {
    snapshot = String(path)
    await real.writeFile(path, 'part', { mode: 0o600 })
    throw failure
  })
  await expect(upload()).rejects.toBe(failure)
  expect(remote.commands).toBe(0)
  expect(runSftpBatch).not.toHaveBeenCalled()
  expect(getWindowsRemoteWriteCapabilities(target).shouldTry('sftp-subsystem')).toBe(true)
  await expect(real.stat(dirname(snapshot))).rejects.toMatchObject({ code: 'ENOENT' })
})

it('keeps the original handle usable after SFTP refusal and skips snapshots on cached fallback', async () => {
  vi.mocked(runSftpBatch).mockRejectedValueOnce(new SftpArgTranslationError('unsupported'))
  await upload()
  expect(Buffer.concat(remote.chunks).equals(original)).toBe(true)
  vi.mocked(fs.mkdtemp).mockRejectedValueOnce(new Error('no temporary storage'))
  remote.chunks = []
  await upload()
  expect(Buffer.concat(remote.chunks).equals(original)).toBe(true)
})

it('stops before staging when cancelled at the end of a snapshot', async () => {
  const controller = new AbortController()
  let snapshot = ''
  vi.mocked(fs.writeFile).mockImplementationOnce(async (path, data, options) => {
    snapshot = String(path)
    await real.writeFile(path, data, options)
    controller.abort()
  })
  await expect(upload(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(remote.commands).toBe(0)
  expect(runSftpBatch).not.toHaveBeenCalled()
  await expect(real.stat(dirname(snapshot))).rejects.toMatchObject({ code: 'ENOENT' })
})

it('rejects a source truncated during the snapshot', async () => {
  afterStat = () => real.truncate(file, 17)
  await expect(upload()).rejects.toThrow('File changed during upload')
  expect(remote.commands).toBe(0)
  expect(runSftpBatch).not.toHaveBeenCalled()
})

it('rejects an incomplete temporary file before staging', async () => {
  vi.mocked(fs.writeFile).mockImplementationOnce(async (path, data, options) => {
    await real.writeFile(path, data, options)
    await real.truncate(String(path), 17)
  })
  await expect(upload()).rejects.toThrow('Incomplete upload snapshot')
  expect(remote.commands).toBe(0)
  expect(runSftpBatch).not.toHaveBeenCalled()
})
