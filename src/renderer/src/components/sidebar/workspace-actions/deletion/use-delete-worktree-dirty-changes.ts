import { useMemo } from 'react'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { GitStatusEntry } from '../../../../../../shared/git/status/git-status-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { WorktreeDeleteState } from '../../../../store/slices/worktrees/teardown/worktree-delete-state-types'
import {
  getDeleteWorktreeChangeCheckStates,
  getDeleteWorktreeDirtyChangeCounts,
  getDeleteWorktreeDirtyChangePreviews
} from './delete-worktree-dirty-change-counts'

export function useDeleteWorktreeDirtyChanges({
  deleteTargets,
  gitStatusByWorktreeIdentity,
  deleteStateByWorktreeId,
  repos
}: {
  deleteTargets: readonly Worktree[]
  gitStatusByWorktreeIdentity: ReadonlyMap<string, readonly GitStatusEntry[] | null>
  deleteStateByWorktreeId: Record<string, WorktreeDeleteState | undefined>
  repos: readonly Repo[]
}) {
  return useMemo(() => {
    const statusInput = {
      deleteTargets,
      gitStatusByWorktreeIdentity,
      repos
    }
    return {
      checkStates: getDeleteWorktreeChangeCheckStates(statusInput),
      counts: getDeleteWorktreeDirtyChangeCounts({ ...statusInput, deleteStateByWorktreeId }),
      previews: getDeleteWorktreeDirtyChangePreviews(statusInput)
    }
  }, [deleteStateByWorktreeId, deleteTargets, gitStatusByWorktreeIdentity, repos])
}
