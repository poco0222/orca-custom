import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { loadWorktreeRemovalRecords } from './worktree-background-removal'
import { beginTerminalInstall, beginWatcherInstall } from './watcher-removal-gate'
import { worktreeRemovalRecordsFile } from './worktree-removal-records'
import {
  closeWorktreeRemovalRecords,
  failedWorktreeRemovals,
  findPendingWorktreeRemovalConflict,
  persistWorktreeRemovalRecords,
  recordWorktreeRemoval
} from './worktree-removal-table'
import { waitForPendingWorktreeRemoval } from './worktree-removal-settlement'
import { sweepStaleWorktreeTrash } from './worktree-trash'

it('keeps the journal and local fences safe until a complete reload succeeds', async () => {
  const dir = await fs.mkdtemp(join(tmpdir(), 'orca-journal-'))
  const file = worktreeRemovalRecordsFile(dir)
  const row = {
    worktreeId: 'repo::feature',
    repoId: 'repo',
    repoPath: dir,
    worktreePath: join(dir, 'feature'),
    branch: 'feature',
    head: '',
    deleteBranch: false,
    force: true,
    requestedAt: 1,
    failure: { message: 'busy', failedAt: 2 }
  }
  const valid = JSON.stringify({ version: 1, removals: [row] })
  const legacy = join(dir, '.orca-worktree-trash', 'wt-123-deadbeef')
  try {
    await fs.mkdir(legacy, { recursive: true })
    await loadWorktreeRemovalRecords(dir)
    expect(await recordWorktreeRemoval(row)).toBeUndefined()
    for (const raw of [
      valid,
      '{',
      '{"version":2,"removals":[]}',
      JSON.stringify({ version: 1, removals: [row, {}] }),
      JSON.stringify({ version: 1, removals: [row, row] }),
      JSON.stringify({ version: 1, removals: [{ ...row, gitdir: 42 }] }),
      JSON.stringify({
        version: 1,
        removals: [
          {
            ...row,
            trashPath: join(dir, 'other', '.orca-trash-11111111-2222-4333-8444-555555555555')
          }
        ]
      })
    ]) {
      await fs.writeFile(file, raw)
      if (raw === valid) {
        vi.spyOn(fs, 'readFile').mockRejectedValueOnce(
          Object.assign(new Error('read failed'), { code: 'EIO' })
        )
      }
      await loadWorktreeRemovalRecords(dir)
      expect(() => beginWatcherInstall(dir)).toThrow()
      expect(() => beginTerminalInstall(dir)).toThrow()
      beginTerminalInstall(dir, 'remote')()
      expect(() => waitForPendingWorktreeRemoval(row.worktreeId)).toThrow()
      expect(waitForPendingWorktreeRemoval(row.worktreeId, 'ssh:other')).toBeUndefined()
      expect(() => findPendingWorktreeRemovalConflict(dir, { branch: 'feature' })).toThrow()
      await expect(recordWorktreeRemoval(row)).rejects.toThrow()
      await persistWorktreeRemovalRecords()
      expect(await fs.readFile(file, 'utf8')).toBe(raw)
      expect(await sweepStaleWorktreeTrash([dir])).toEqual({ removed: 0 })
      expect(failedWorktreeRemovals.size).toBe(0)
    }
    const damaged = Buffer.from(valid)
    damaged[damaged.indexOf('busy')] = 0xff
    await fs.writeFile(file, damaged)
    await loadWorktreeRemovalRecords(dir)
    await expect(recordWorktreeRemoval(row)).rejects.toThrow()
    const preserved = await fs.readFile(file)
    expect(preserved).toHaveLength(damaged.length)
    expect(preserved.equals(damaged)).toBe(true)
    await fs.writeFile(file, valid)
    await loadWorktreeRemovalRecords(dir)
    expect(findPendingWorktreeRemovalConflict(dir, { branch: 'feature' })).toEqual(row)
    beginWatcherInstall(dir)()
    expect(await sweepStaleWorktreeTrash([dir])).toEqual({ removed: 1 })
  } finally {
    vi.restoreAllMocks()
    failedWorktreeRemovals.clear()
    await closeWorktreeRemovalRecords()
    await fs.rm(dir, { recursive: true, force: true })
  }
})
