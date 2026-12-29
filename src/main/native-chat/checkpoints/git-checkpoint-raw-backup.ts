import { randomUUID } from 'node:crypto'
import { chmod, copyFile, lstat, mkdir, readlink, rename, rm, symlink } from 'node:fs/promises'
import path from 'node:path'
import { isAbsentFsError } from './git-checkpoint-attributes-guard'
import {
  assertParentContainedInRoot,
  canSafelyOverwriteForRollback,
  copyFileNoFollow,
  filesHaveSameBytes,
  pathStatFingerprint,
  resolveContainedHostTarget,
  snapshotDirectoryTree
} from './git-checkpoint-file-identity'
import {
  prepareMoveGuard,
  type ApprovedDirectorySnapshot,
  type CleanPolicy
} from './git-checkpoint-move-guard'
import { CleanDirectoryHistory } from './git-checkpoint-path-containment'
export type { ApprovedDirectorySnapshot } from './git-checkpoint-move-guard'

type EntryLocation = {
  baseDir: string
  hostBaseDir: string
  relPath: string
  hostPath: string
  wslDistro?: string | null
  commitOid?: string
  expectedBlobOid?: string
  blockingAncestor?: boolean
}

type BackupEntry =
  | (EntryLocation & { kind: 'absent' })
  | (EntryLocation & { kind: 'file'; backupPath: string; mode: number; preFingerprint: string })
  | (EntryLocation & { kind: 'moved'; backupPath: string; treeSnapshot?: string })
  | (EntryLocation & { kind: 'symlink'; target: string; preFingerprint: string })

/**
 * Byte-for-byte working-tree backup taken right before files are overwritten or cleaned.
 * Enforces workspace containment, lossless bigint identity, and byte-exact rollback provenance.
 */
export class RawWorkspaceBackup {
  private readonly entries = new Map<string, BackupEntry>()
  private readonly verified = new Set<string>()
  private counter = 0

  private constructor(
    readonly backupDir: string,
    private readonly clean: CleanDirectoryHistory
  ) {}

  static async create(parentDir: string, operationId: string): Promise<RawWorkspaceBackup> {
    const safeOp = operationId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32)
    const dir = path.join(parentDir, `orca-rewind-backup-${safeOp}-${randomUUID().slice(0, 8)}`)
    await mkdir(dir, { recursive: true })
    // Stamp the start with the workspace's own filesystem clock (same device): Windows file times
    // run ~1 ms ahead of Date.now(), which flagged files written just before rewind as edited.
    const { mtimeNs } = await lstat(dir, { bigint: true })
    return new RawWorkspaceBackup(dir, new CleanDirectoryHistory(mtimeNs))
  }

  /** Record a file/symlink/directory (or blocking ancestor) before `git restore` overwrites it. */
  async capturePath(
    baseDir: string,
    relPath: string,
    wslDistro?: string | null,
    expectedBlobOid?: string,
    commitOid?: string,
    blockingAncestor = false,
    approvedDirectories?: ReadonlyMap<string, ApprovedDirectorySnapshot>
  ): Promise<void> {
    const resolved = resolveContainedHostTarget(baseDir, relPath, wslDistro)
    if (!resolved) {
      throw new Error(`Unsafe or out-of-workspace path during restore backup: ${relPath}`)
    }
    if (this.entries.has(resolved.hostPath)) {
      return
    }
    const { hostBaseDir, hostPath } = resolved
    const loc: EntryLocation = {
      baseDir,
      hostBaseDir,
      relPath,
      hostPath,
      wslDistro,
      ...(commitOid ? { commitOid } : {})
    }
    const extra = {
      ...(expectedBlobOid ? { expectedBlobOid } : {}),
      ...(blockingAncestor ? { blockingAncestor: true } : {})
    }
    if (!blockingAncestor && (await this.captureBlockingAncestor(baseDir, relPath, wslDistro))) {
      this.entries.set(hostPath, {
        ...loc,
        kind: 'absent',
        ...(expectedBlobOid ? { expectedBlobOid } : {})
      })
      return
    }
    let info
    try {
      info = await lstat(hostPath, { bigint: true })
    } catch (error) {
      if (!isAbsentFsError(error)) {
        throw error
      }
      await this.captureBlockingAncestor(baseDir, relPath, wslDistro)
      this.entries.set(hostPath, {
        ...loc,
        kind: 'absent',
        ...(expectedBlobOid ? { expectedBlobOid } : {})
      })
      return
    }
    const preFingerprint = `${info.dev}:${info.ino}:${info.mode}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`
    if (info.isSymbolicLink()) {
      const target = await readlink(hostPath)
      this.entries.set(hostPath, { ...loc, kind: 'symlink', target, preFingerprint, ...extra })
      return
    }
    if (info.isDirectory()) {
      const approved = approvedDirectories?.get(hostPath)
      if (!approved || approved.rootIdentity !== `${info.dev}:${info.ino}`) {
        throw new Error(`Refused to replace unverified directory during restore: ${relPath}`)
      }
      const moved = await this.moveOutPath(baseDir, relPath, wslDistro, {
        expectedBlobOid,
        commitOid,
        approvedDir: approved
      })
      if (moved !== 'moved') {
        throw new Error(`Could not move directory before restore: ${relPath}`)
      }
      return
    }
    if (info.isFile()) {
      await assertParentContainedInRoot(hostBaseDir, hostPath)
      const backupPath = path.join(this.backupDir, `blob-${++this.counter}`)
      await copyFileNoFollow(hostPath, backupPath)
      const mode = Number(info.mode & 0o7777n)
      this.entries.set(hostPath, {
        ...loc,
        kind: 'file',
        backupPath,
        mode,
        preFingerprint,
        ...extra
      })
      return
    }
    throw new Error(`Unsupported filesystem entry during restore backup: ${relPath}`)
  }

  private async captureBlockingAncestor(
    baseDir: string,
    relPath: string,
    wslDistro?: string | null
  ): Promise<boolean> {
    const segments = relPath.replace(/\/+$/, '').split('/')
    let current = ''
    for (let i = 0; i + 1 < segments.length; i++) {
      current = current ? `${current}/${segments[i]}` : segments[i]!
      const ancestor = resolveContainedHostTarget(baseDir, current, wslDistro)
      if (!ancestor) {
        throw new Error(`Unsafe or out-of-workspace ancestor path during restore: ${current}`)
      }
      let info
      try {
        info = await lstat(ancestor.hostPath)
      } catch (error) {
        if (!isAbsentFsError(error)) {
          throw error
        }
        return false
      }
      if (!info.isDirectory()) {
        await this.capturePath(baseDir, current, wslDistro, undefined, undefined, true)
        return true
      }
    }
    return false
  }

  /** Atomically move an untracked clean candidate or replaced directory out of the workspace; fails closed on EXDEV or post-start edit. */
  async moveOutPath(
    baseDir: string,
    relPath: string,
    wslDistro?: string | null,
    options: {
      expectedBlobOid?: string
      commitOid?: string
      approvedDir?: ApprovedDirectorySnapshot
      cleanPolicy?: CleanPolicy
    } = {}
  ): Promise<'moved' | 'missing' | 'invalid'> {
    const resolved = resolveContainedHostTarget(baseDir, relPath, wslDistro)
    if (!resolved) {
      return 'invalid'
    }
    const { expectedBlobOid, commitOid } = options
    const { hostBaseDir, hostPath } = resolved
    let info
    try {
      info = await lstat(hostPath, { bigint: true })
    } catch (error) {
      if (!isAbsentFsError(error)) {
        throw error
      }
      return 'missing'
    }
    if (this.entries.has(hostPath)) {
      throw new Error(`Path was recreated during rewind: ${relPath}`)
    }
    const guard = await prepareMoveGuard({ ...resolved, relPath }, info, this.clean, options)
    const backupPath = path.join(this.backupDir, `clean-${++this.counter}`)
    await rename(hostPath, backupPath)
    // Rollback must own this move even if the very first verification read fails.
    this.entries.set(hostPath, {
      baseDir,
      hostBaseDir,
      relPath,
      hostPath,
      wslDistro,
      kind: 'moved',
      backupPath,
      treeSnapshot: guard.treeSnapshot,
      ...(commitOid ? { commitOid } : {}),
      ...(expectedBlobOid ? { expectedBlobOid } : {})
    })
    await guard.verify(backupPath)
    return 'moved'
  }

  /** Abort before `git restore` mutates disk if any newly backed-up path changed (stat or bytes). */
  async verifyPreRestoreUnchanged(): Promise<void> {
    for (const [hostPath, entry] of this.entries) {
      if (this.verified.has(hostPath)) {
        continue
      }
      this.verified.add(hostPath)
      if (entry.kind === 'moved') {
        continue
      }
      const current = await pathStatFingerprint(entry.hostPath)
      const expected = entry.kind === 'absent' ? 'absent' : entry.preFingerprint
      if (current !== expected) {
        throw new Error(`Workspace file changed concurrently before restore: ${entry.hostPath}`)
      }
      if (entry.kind === 'file' && !(await filesHaveSameBytes(entry.hostPath, entry.backupPath))) {
        throw new Error(`Workspace file bytes changed before restore: ${entry.hostPath}`)
      }
    }
  }

  /** Best-effort per-entry rollback (LIFO); enforces workspace containment and byte-exact ownership. */
  async rollback(): Promise<{ failed: number; errors: unknown[] }> {
    const errors: unknown[] = []
    for (const entry of [...this.entries.values()].toReversed()) {
      try {
        const verdict = await canSafelyOverwriteForRollback(entry)
        if (verdict === 'already-original') {
          continue
        }
        if (verdict === 'conflict') {
          errors.push(
            new Error(`Skipped rollback for unproven/concurrently modified path: ${entry.hostPath}`)
          )
          continue
        }
        await assertParentContainedInRoot(entry.hostBaseDir, entry.hostPath)
        if (entry.kind === 'absent') {
          await rm(entry.hostPath, { recursive: true, force: true })
          continue
        }
        await mkdir(path.dirname(entry.hostPath), { recursive: true })
        await assertParentContainedInRoot(entry.hostBaseDir, entry.hostPath)
        if (entry.kind !== 'moved' || entry.expectedBlobOid) {
          await rm(entry.hostPath, { recursive: true, force: true })
        } else if ((await pathStatFingerprint(entry.hostPath)) !== 'absent') {
          throw new Error(`Path was recreated during rollback: ${entry.hostPath}`)
        }
        if (entry.kind === 'moved') {
          await rename(entry.backupPath, entry.hostPath)
          this.entries.delete(entry.hostPath)
        } else if (entry.kind === 'symlink') {
          await symlink(entry.target, entry.hostPath)
        } else {
          await copyFile(entry.backupPath, entry.hostPath)
          await chmod(entry.hostPath, entry.mode)
        }
      } catch (error) {
        errors.push(error)
      }
    }
    return { failed: errors.length, errors }
  }

  async cleanup(): Promise<void> {
    // Open handles can still write into a moved directory during subsequent clean passes.
    for (const entry of this.entries.values()) {
      if (entry.kind !== 'moved') {
        continue
      }
      if (!entry.commitOid && (await pathStatFingerprint(entry.hostPath)) !== 'absent') {
        throw new Error(`Path was recreated during rewind: ${entry.relPath}`)
      }
      if (!entry.treeSnapshot) {
        continue
      }
      const tree = await snapshotDirectoryTree(entry.backupPath)
      if (tree?.digest !== entry.treeSnapshot) {
        throw new Error(`Directory changed after rewind move: ${entry.relPath}`)
      }
    }
    await rm(this.backupDir, { recursive: true, force: true }).catch(() => {})
  }
}
