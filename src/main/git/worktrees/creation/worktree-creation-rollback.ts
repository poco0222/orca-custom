import { isShowRefNoMatchError } from '../../../../shared/git/refs/git-show-ref-no-match'
import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import { isFullGitObjectId } from '../../refs/resolution/commit-object-ref'
import { forceDeleteLocalBranch, localBranchExists } from '../removal/worktree-branch-removal'
import { removeWorktree } from '../removal/worktree-removal'
import {
  gitExecOptions,
  type CreatedWorktreeBranch,
  type GitWorktreeExecOptions
} from '../worktree-operation-options'

export class WorktreeRollbackError extends Error {
  constructor(error: unknown, detail: string) {
    super(`${error instanceof Error ? error.message : String(error)} (${detail})`, { cause: error })
  }
}

export async function deleteCreatedBranch(
  repoPath: string,
  created: CreatedWorktreeBranch,
  options: GitWorktreeExecOptions,
  confirmedCreation: boolean
): Promise<boolean> {
  const { branch, startPoint, oid } = created
  const ref = `refs/heads/${branch}`
  const run = (args: string[]) => gitExecFileAsync(args, gitExecOptions(repoPath, options))
  try {
    if (!(await localBranchExists(repoPath, branch, options))) {
      return true
    }
    const { stdout, stderr } = await run([
      '-c',
      'log.date=default',
      'log',
      '-g',
      '-n',
      '2',
      '--no-show-signature',
      '--format=%H%x09%gs',
      ref,
      '--'
    ])
    if (stderr.trim()) {
      return false
    }
    const log = stdout.trimEnd()
    let expected = oid
    if (log) {
      const loggedOid = log.split('\t', 1)[0]
      if (
        (oid && oid !== loggedOid) ||
        log !== `${loggedOid}\tbranch: Created from ${startPoint}`
      ) {
        return false
      }
      expected = loggedOid
    } else {
      // A missing log is not proof of creation, nor is an empty or unreadable log.
      if (
        !confirmedCreation ||
        !oid ||
        (await run(['config', '--bool', '--get', 'core.logAllRefUpdates'])).stdout.trim() !==
          'false'
      ) {
        return false
      }
      try {
        await run(['reflog', 'exists', ref])
        return false
      } catch (error) {
        if (!isShowRefNoMatchError(error)) {
          return false
        }
      }
    }
    if (!expected || !isFullGitObjectId(expected)) {
      return false
    }
    await forceDeleteLocalBranch(repoPath, branch, expected, undefined, options)
    return true
  } catch (error) {
    console.warn(`Could not safely roll back branch "${branch}"`, error)
    return false
  }
}

export async function rollbackCreatedWorktree(
  repoPath: string,
  worktreePath: string,
  created: CreatedWorktreeBranch | undefined,
  options: GitWorktreeExecOptions,
  error: unknown
): Promise<unknown> {
  try {
    const result = await removeWorktree(repoPath, worktreePath, true, {
      ...options,
      deleteBranch: false
    })
    const retained = created && !(await deleteCreatedBranch(repoPath, created, options, true))
    const details = [
      retained && `kept branch "${created.branch}" because it could not be safely deleted`,
      result.preservedBranch && `saved detached commits on "${result.preservedBranch.branchName}"`
    ].filter(Boolean)
    return details.length ? new WorktreeRollbackError(error, details.join(', ')) : error
  } catch (cleanupError) {
    console.warn('Failed to remove partially created worktree', cleanupError)
    return Object.assign(
      new WorktreeRollbackError(
        error,
        `cleanup also failed — the partially created worktree at "${worktreePath}" may need manual removal`
      ),
      { cleanupFailed: true }
    )
  }
}
