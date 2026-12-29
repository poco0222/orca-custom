// The sidecar persists before deletion without waiting for batched profile writes or entering profile exports.
import { lstat, readFile } from 'node:fs/promises'
import { getErrorCode } from '../../git/worktrees/worktree-operation-options'
import { getPathOps } from './worktree-removal-home-guard'
import {
  sidecarSnapshotFile,
  withSidecarSnapshotQueue,
  writeSidecarSnapshot
} from '../../filesystem/sidecar-snapshot-file'
import { isWorktreeTrashPath } from './worktree-trash-rename'

const RECORDS_FILE_NAME = 'orca-worktree-removals.json'
const RECORDS_VERSION = 1

/** Accepted choices needed to resume this host's removal after a restart. */
export type WorktreeRemovalRecord = {
  worktreeId: string
  repoId: string
  repoPath: string
  worktreePath: string
  /** Unique sibling `.orca-trash-<uuid>` path already moved aside; retries delete only this path. */
  trashPath?: string
  /** Short branch name the checkout had; empty when detached. */
  branch: string
  /** Branch head when the removal was accepted; empty when unknown. */
  head: string
  /** Admin entry the checkout's `.git` file named when accepted; a leftover naming another is not this checkout. */
  gitdir?: string
  deleteBranch: boolean
  force: boolean
  requestedAt: number
  /** Cleanup failed; files, Git ownership or metadata may still need an explicit retry. */
  failure?: WorktreeRemovalFailure
}

export type WorktreeRemovalFailure = {
  message: string
  failedAt: number
}

type PersistedWorktreeRemovalRecords = {
  version: number
  removals: WorktreeRemovalRecord[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseFailure(value: unknown): WorktreeRemovalFailure | null | undefined {
  if (value === undefined) {
    return undefined
  }
  return isRecord(value) &&
    typeof value.message === 'string' &&
    typeof value.failedAt === 'number' &&
    Number.isFinite(value.failedAt)
    ? { message: value.message, failedAt: value.failedAt }
    : null
}

function isTrashSibling(path: string, trash: string): boolean {
  const ops = getPathOps(path)
  return (
    isWorktreeTrashPath(trash) &&
    ops.isAbsolute(trash) &&
    ops.relative(path, trash) !== '' &&
    ops.relative(ops.dirname(ops.resolve(path)), ops.dirname(ops.resolve(trash))) === ''
  )
}

function parseRecord(value: unknown): WorktreeRemovalRecord | null {
  const failure = isRecord(value) ? parseFailure(value.failure) : null
  if (
    failure === null ||
    !isRecord(value) ||
    typeof value.worktreeId !== 'string' ||
    typeof value.repoId !== 'string' ||
    typeof value.repoPath !== 'string' ||
    typeof value.worktreePath !== 'string' ||
    (value.trashPath !== undefined &&
      (typeof value.trashPath !== 'string' ||
        !isTrashSibling(value.worktreePath, value.trashPath))) ||
    !value.worktreeId ||
    !value.repoId ||
    !getPathOps(value.repoPath).isAbsolute(value.repoPath) ||
    !getPathOps(value.worktreePath).isAbsolute(value.worktreePath) ||
    (value.gitdir !== undefined && (typeof value.gitdir !== 'string' || !value.gitdir)) ||
    typeof value.branch !== 'string' ||
    typeof value.head !== 'string' ||
    typeof value.deleteBranch !== 'boolean' ||
    typeof value.force !== 'boolean' ||
    typeof value.requestedAt !== 'number' ||
    !Number.isFinite(value.requestedAt)
  ) {
    return null
  }
  return {
    worktreeId: value.worktreeId,
    repoId: value.repoId,
    repoPath: value.repoPath,
    worktreePath: value.worktreePath,
    ...(typeof value.trashPath === 'string' ? { trashPath: value.trashPath } : {}),
    branch: value.branch,
    head: value.head,
    deleteBranch: value.deleteBranch,
    force: value.force,
    requestedAt: value.requestedAt,
    ...(typeof value.gitdir === 'string' && value.gitdir ? { gitdir: value.gitdir } : {}),
    ...(failure ? { failure } : {})
  }
}

export function worktreeRemovalRecordsFile(directory: string): string {
  return sidecarSnapshotFile(directory, RECORDS_FILE_NAME)
}

export async function readWorktreeRemovalRecords(
  directory: string
): Promise<WorktreeRemovalRecord[]> {
  const file = worktreeRemovalRecordsFile(directory)
  let raw: string
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(file))
  } catch (error) {
    if (getErrorCode(error) === 'ENOENT') {
      // A dangling link or transient read failure must not authorize overwriting the journal.
      try {
        await lstat(file)
      } catch (probeError) {
        if (getErrorCode(probeError) === 'ENOENT') {
          return []
        }
        throw probeError
      }
    }
    throw error
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    // JSON.parse diagnostics may quote the contents of the journal.
    throw new Error('Malformed workspace deletion journal')
  }
  if (!isRecord(parsed) || parsed.version !== RECORDS_VERSION || !Array.isArray(parsed.removals)) {
    throw new Error('Invalid or unsupported workspace deletion journal')
  }
  const ids = new Set<string>()
  return parsed.removals.map((entry: unknown) => {
    const record = parseRecord(entry)
    if (!record || ids.has(record.worktreeId)) {
      throw new Error('Invalid workspace deletion record')
    }
    ids.add(record.worktreeId)
    return record
  })
}

/** Read current records when the queued write runs so newer state wins; returning null skips a redundant write. */
export function writeWorktreeRemovalRecords(
  directory: string,
  current: () => WorktreeRemovalRecord[] | null,
  committed?: () => void
): Promise<void> {
  const file = worktreeRemovalRecordsFile(directory)
  return withSidecarSnapshotQueue(file, async () => {
    const removals = current()
    if (removals === null) {
      return
    }
    await writeSidecarSnapshot(file, {
      version: RECORDS_VERSION,
      removals
    } satisfies PersistedWorktreeRemovalRecords)
    committed?.()
  })
}
