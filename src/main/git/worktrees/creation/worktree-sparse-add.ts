import { checkoutWorkersGitArgs } from './checkout-workers-git-args'
import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import { retryOnGitLockContention } from '../../../../shared/git/commands/git-lock-contention'
import { rollbackCreatedWorktree } from './worktree-creation-rollback'
import { addWorktreeDeferringLocalBaseUpdate } from './worktree-add'
import type {
  AddWorktreeOptions,
  AddWorktreeResult,
  SparseWorktreeCreateError
} from '../worktree-operation-options'
import { gitExecOptions } from '../worktree-operation-options'
import { invalidateSparseCheckoutState } from '../sparse-checkout/worktree-sparse-checkout-cache'

export async function addSparseWorktree(
  repoPath: string,
  worktreePath: string,
  branch: string,
  directories: string[],
  baseBranch?: string,
  refreshLocalBaseRef = false,
  options: AddWorktreeOptions = {}
): Promise<AddWorktreeResult> {
  let created = false
  let addResult: AddWorktreeResult = {}
  try {
    const added = await addWorktreeDeferringLocalBaseUpdate(
      repoPath,
      worktreePath,
      branch,
      baseBranch,
      refreshLocalBaseRef,
      true,
      options
    )
    addResult = added.result
    created = true
    const [checkoutWorkersArgs] = await Promise.all([
      checkoutWorkersGitArgs(worktreePath, options),
      // Why: init is a multi-step config migration that skips itself once begun, so it is never retried.
      gitExecFileAsync(['sparse-checkout', 'init', '--cone'], gitExecOptions(worktreePath, options))
    ])
    await retryOnGitLockContention(() =>
      gitExecFileAsync(['sparse-checkout', 'set', '--', ...directories], {
        ...gitExecOptions(worktreePath, options),
        admissionClass: 'checkout'
      })
    )
    invalidateSparseCheckoutState(repoPath, worktreePath)
    await gitExecFileAsync([...checkoutWorkersArgs, 'checkout', branch], {
      ...gitExecOptions(worktreePath, options),
      admissionClass: 'checkout'
    })
    added.updateCheckedOutLocalBase?.()
    return addResult
  } catch (error) {
    const wrapped: SparseWorktreeCreateError =
      error instanceof Error ? (error as SparseWorktreeCreateError) : new Error(String(error))
    if (created) {
      throw await rollbackCreatedWorktree(
        repoPath,
        worktreePath,
        addResult.createdBranch,
        options.wslDistro ? { wslDistro: options.wslDistro } : {},
        wrapped
      )
    }
    throw wrapped
  }
}
