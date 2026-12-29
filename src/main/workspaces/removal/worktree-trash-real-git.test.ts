import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installRealWorkerThreadChildProcesses } from '../../worker-thread-child-process/worker-thread-child-process-real.test-fixtures'
import * as native from '../../filesystem/asar-transparent-fs'
import { readCheckoutMarkerIdentity } from './worktree-removal-gitdir-identity'
import {
  collectWorktreeTrashSweepRoots,
  renameDirectoryToWorktreeTrash,
  sweepStaleWorktreeTrash,
  WORKTREE_TRASH_DIR_NAME
} from './worktree-trash'

installRealWorkerThreadChildProcesses()
let scratchDir: string
let repoPath: string
let workspaceRoot: string

function git(args: string[]): void {
  execFileSync('git', args, { cwd: repoPath, stdio: 'pipe' })
}

beforeEach(async () => {
  scratchDir = await realpath(await mkdtemp(join(tmpdir(), 'orca-trash-git-')))
  repoPath = join(scratchDir, 'repo')
  workspaceRoot = join(scratchDir, 'workspaces')
  await mkdir(repoPath)
  await mkdir(workspaceRoot)
  git(['init', '-q'])
  git([
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'user.name=test',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--allow-empty',
    '-qm',
    'initial'
  ])
})
afterEach(async () => {
  vi.restoreAllMocks()
  await rm(scratchDir, { recursive: true, force: true })
})

it('protects a registered flat worktree with no marker even when it has the old repo container name', async () => {
  const base = join(scratchDir, 'flat')
  const flat = join(base, 'repo')
  git(['worktree', 'add', '--detach', flat])
  await unlink(join(flat, '.git'))
  const entry = join(flat, WORKTREE_TRASH_DIR_NAME, 'wt-123-deadbeef')
  const unknown = join(base, 'unknown', WORKTREE_TRASH_DIR_NAME, 'wt-123-deadbeef')
  await mkdir(entry, { recursive: true })
  await mkdir(unknown, { recursive: true })
  const repo = { id: 'repo', path: repoPath, displayName: 'app', badgeColor: '#000', addedAt: 1 }
  const roots = await collectWorktreeTrashSweepRoots([repo], {
    workspaceDir: base,
    nestWorkspaces: false
  })
  expect(await sweepStaleWorktreeTrash(roots)).toEqual({ removed: 0 })
  expect(existsSync(entry)).toBe(true)
  expect(existsSync(unknown)).toBe(true)
})

it('keeps old trash when the Git catalog cannot be read, then sweeps after recovery', async () => {
  const entry = join(workspaceRoot, 'repo', WORKTREE_TRASH_DIR_NAME, 'wt-123-deadbeef')
  await mkdir(entry, { recursive: true })
  const repo = { id: 'repo', path: repoPath, displayName: 'app', badgeColor: '#000', addedAt: 1 }
  const roots = await collectWorktreeTrashSweepRoots([repo], {
    workspaceDir: workspaceRoot,
    nestWorkspaces: false
  })
  const offline = join(scratchDir, 'offline')
  await native.rename(repoPath, offline)
  expect(await sweepStaleWorktreeTrash(roots)).toEqual({ removed: 0 })
  expect(existsSync(entry)).toBe(true)
  await native.rename(offline, repoPath)
  expect(await sweepStaleWorktreeTrash(roots)).toEqual({ removed: 1 })
  expect(existsSync(entry)).toBe(false)
})

it('verifies the original checkout even if its name already looks like trash', async () => {
  const source = join(workspaceRoot, '.orca-trash-11111111-2222-4333-8444-555555555555')
  git(['worktree', 'add', '--detach', source])
  await expect(renameDirectoryToWorktreeTrash(source, { expectedRoot: 'wrong' })).rejects.toThrow()
  await expect(
    renameDirectoryToWorktreeTrash(source, { expectedMarker: 'wrong' })
  ).rejects.toThrow()
  expect(existsSync(join(source, '.git'))).toBe(true)
  const expectedMarker = await readCheckoutMarkerIdentity(source)
  const rename = native.rename
  vi.spyOn(native, 'rename').mockImplementationOnce(async (from, to) => {
    await rename(from, to)
    await writeFile(join(to, '.git'), 'gitdir: /unrelated/other-worktree\n')
  })
  await expect(renameDirectoryToWorktreeTrash(source, { expectedMarker })).rejects.toThrow()
  expect(existsSync(join(source, '.git'))).toBe(true)
  const moved = await renameDirectoryToWorktreeTrash(source, {
    expectedMarker: await readCheckoutMarkerIdentity(source)
  })
  expect(moved).not.toBe(source)
  expect(existsSync(join(moved!, '.git'))).toBe(true)
})
