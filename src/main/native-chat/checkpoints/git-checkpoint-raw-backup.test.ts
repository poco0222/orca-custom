import type * as FsPromises from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { runRestoreCleanPasses } from './git-checkpoint-restore-clean'
import { buildCheckpointEnv } from './git-checkpoint-env'
import { installRealWorkerThreadChildProcesses } from '../../worker-thread-child-process/worker-thread-child-process-real.test-fixtures'
import { lstat, rename, readFile, mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { RawWorkspaceBackup } from './git-checkpoint-raw-backup'

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof FsPromises>()
  return { ...fs, lstat: vi.fn(fs.lstat), rename: vi.fn(fs.rename) }
})
const fs = await vi.importActual<typeof FsPromises>('node:fs/promises')

installRealWorkerThreadChildProcesses()
const roots: string[] = []

afterEach(async () => {
  vi.restoreAllMocks()
  vi.mocked(lstat).mockReset()
  vi.mocked(rename).mockReset()
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true })
  }
})

it('stamps the rewind start with the filesystem clock, not Date.now()', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'orca-raw-backup-'))
  roots.push(root)
  const workspace = path.join(root, 'workspace')
  await mkdir(workspace)
  await writeFile(path.join(workspace, 'before.txt'), 'before')
  await writeFile(path.join(workspace, 'after.txt'), 'after')
  const editedAfterStart = new Date(Date.now() + 60_000)
  await utimes(path.join(workspace, 'after.txt'), editedAfterStart, editedAfterStart)
  // A system clock that lags the filesystem clock, as Date.now() does against NTFS file times.
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 1_000)

  const backup = await RawWorkspaceBackup.create(path.join(root, 'backups'), 'op')

  await expect(backup.moveOutPath(workspace, 'before.txt')).resolves.toBe('moved')
  await expect(backup.moveOutPath(workspace, 'after.txt')).rejects.toThrow(
    'Untracked file was modified after rewind started: after.txt'
  )
})

async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), 'orca-raw-backup-'))
  roots.push(root)
  const workspace = path.join(root, 'workspace')
  const dir = path.join(workspace, 'dir')
  await mkdir(dir, { recursive: true })
  const file = path.join(dir, 'save')
  await writeFile(file, 'original')
  const backup = await RawWorkspaceBackup.create(root, 'op')
  return { workspace, dir, file, backup }
}

it.each(['target', 'ancestor', 'clean'])(
  'stops on %s lookup failure without recording an absence',
  async (where) => {
    const { workspace, file, backup } = await setup()
    const error = Object.assign(new Error('read failure'), { code: 'EIO' })
    vi.mocked(lstat).mockRejectedValueOnce(error)
    await expect(
      where === 'clean'
        ? backup.moveOutPath(workspace, 'dir')
        : backup.capturePath(
            where === 'ancestor' ? workspace : path.dirname(file),
            where === 'ancestor' ? 'dir/save' : 'save'
          )
    ).rejects.toBe(error)
    expect((await backup.rollback()).failed).toBe(0)
    expect(await readFile(file, 'utf8')).toBe('original')
  }
)

it.each(['mtime', 'ctime'])(
  'protects an edited child before the first scan (%s)',
  async (stamp) => {
    const { workspace, file, backup } = await setup()
    await writeFile(file, 'saved')
    const time = stamp === 'mtime' ? new Date(Date.now() + 60000) : new Date(0)
    await utimes(file, time, time)
    await expect(backup.moveOutPath(workspace, 'dir/')).rejects.toThrow()
    expect(await readFile(file, 'utf8')).toBe('saved')
  }
)

it.each(['tree', 'policy', 'error'])(
  'rolls back a directory if verification after rename fails (%s)',
  async (cause) => {
    const { workspace, file, backup } = await setup()
    vi.mocked(rename).mockImplementationOnce(async (from, to) => {
      await fs.rename(from, to)
      if (cause === 'tree') {
        await writeFile(path.join(String(to), 'save'), 'saved')
      }
      if (cause === 'policy') {
        await writeFile(path.join(workspace, '.gitignore'), 'dir/\n')
      }
      if (cause === 'error') {
        vi.mocked(lstat).mockRejectedValueOnce(
          Object.assign(new Error('read failure'), { code: 'EIO' })
        )
      }
    })
    await expect(backup.moveOutPath(workspace, 'dir/')).rejects.toThrow()
    expect((await backup.rollback()).failed).toBe(0)
    expect(await readFile(file, 'utf8')).toBe(cause === 'tree' ? 'saved' : 'original')
  }
)

it('preserves both copies when a later clean pass finds a recreated path', async () => {
  const { workspace, dir, file, backup } = await setup()
  await backup.moveOutPath(workspace, 'dir/')
  await mkdir(dir)
  await writeFile(file, 'saved')
  await expect(backup.moveOutPath(workspace, 'dir')).rejects.toThrow()
  expect((await backup.rollback()).failed).toBe(1)
  await expect(backup.cleanup()).rejects.toThrow()
  expect(await readFile(file, 'utf8')).toBe('saved')
  expect(await readFile(path.join(backup.backupDir, 'clean-1', 'save'), 'utf8')).toBe('original')
})

it('keeps a save through an open file handle after the directory was moved', async () => {
  const { workspace, file, backup } = await setup()
  const handle = await fs.open(file, 'r+')
  try {
    await backup.moveOutPath(workspace, 'dir/')
    await handle.writeFile('replaced')
  } finally {
    await handle.close()
  }
  await expect(backup.cleanup()).rejects.toThrow()
  expect((await backup.rollback()).failed).toBe(0)
  await backup.cleanup()
  expect(await readFile(file, 'utf8')).toBe('replaced')
})

it.each([
  ['.gitignore', 'dir/', 'dir/save', ''],
  ['packages/app/.gitignore', 'dist/', 'packages/app/dist/bundle.js', ''],
  ['.gitignore', '*.log', 'a/b/debug.log', 'a/b/app.ts']
])('cleans paths exposed by removing %s containing %s', async (ignore, rule, hidden, visible) => {
  const root = await mkdtemp(path.join(tmpdir(), 'orca-clean-passes-'))
  roots.push(root)
  const workspace = path.join(root, 'workspace')
  const file = path.join(workspace, hidden)
  await mkdir(path.dirname(file), { recursive: true })
  await promisify(execFile)('git', ['init', '-q'], { cwd: workspace })
  await writeFile(path.join(workspace, ignore), `${rule}\n`)
  await writeFile(file, 'original')
  if (visible) {
    await writeFile(path.join(workspace, visible), 'code')
  }
  const backup = await RawWorkspaceBackup.create(root, 'passes')
  await runRestoreCleanPasses({
    target: { cwd: workspace },
    longPaths: [],
    env: buildCheckpointEnv(),
    wslDistro: undefined,
    lfsFilters: [],
    protectedLfsPaths: new Set(),
    backup,
    recreateWorkspace: async () => {}
  })
  await expect(lstat(file)).rejects.toMatchObject({ code: 'ENOENT' })
  await expect(lstat(path.join(workspace, ignore))).rejects.toMatchObject({ code: 'ENOENT' })
  if (visible) {
    await expect(lstat(path.join(workspace, visible))).rejects.toMatchObject({ code: 'ENOENT' })
  }
  if (hidden === 'dir/save') {
    expect((await backup.rollback()).failed).toBe(0)
    expect(await readFile(file, 'utf8')).toBe('original')
  } else {
    await backup.cleanup()
  }
})

it.each(['edit', 'add', 'replace', '.git', 'recreate'])(
  'rejects an external %s below a parent touched by an earlier move',
  async (change) => {
    const root = await mkdtemp(path.join(tmpdir(), 'orca-parent-'))
    roots.push(root)
    const workspace = path.join(root, 'workspace')
    const parent = path.join(workspace, 'a', 'b')
    await mkdir(parent, { recursive: true })
    const file = path.join(parent, 'debug.log')
    await writeFile(file, 'before')
    await writeFile(path.join(parent, 'app.ts'), 'code')
    const backup = await RawWorkspaceBackup.create(root, 'parent')
    await backup.moveOutPath(workspace, 'a/b/app.ts')
    if (change === 'replace') {
      await rename(parent, path.join(root, 'old'))
      await mkdir(parent)
    } else if (change === 'edit') {
      await writeFile(file, 'edited')
      await utimes(file, 0, 0)
    } else {
      await writeFile(path.join(parent, change === 'recreate' ? 'app.ts' : change), 'external')
    }
    await expect(backup.moveOutPath(workspace, 'a/')).rejects.toThrow()
    expect((await lstat(parent)).isDirectory()).toBe(true)
  }
)
