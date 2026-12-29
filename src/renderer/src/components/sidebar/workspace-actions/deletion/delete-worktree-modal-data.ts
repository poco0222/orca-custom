import type { AppState } from '@/store/types'
import { getIndexedAllWorktrees } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { getWorkspaceDeleteLineage } from './workspace-delete-lineage'
import { toWorktreeDeleteIdentities } from './worktree-delete-request'

/** Identities the single-workspace delete dialog confirms: the row and its current descendants. */
export function getDeleteWorktreeModalTarget(
  state: Pick<AppState, 'worktreesByRepo' | 'worktreeLineageById'>,
  target: Worktree
): { hasLineageChildren: boolean; modalData: Record<string, unknown> } {
  const lineage = getWorkspaceDeleteLineage(
    target,
    getIndexedAllWorktrees(selectWorktreesByRepo(state)),
    state.worktreeLineageById
  )
  const hasLineageChildren = lineage.descendants.length > 0
  return {
    hasLineageChildren,
    modalData: {
      worktreeId: target.id,
      worktreeDeleteIdentities: toWorktreeDeleteIdentities([target]),
      ...(hasLineageChildren
        ? {
            lineageDeleteIdentities: toWorktreeDeleteIdentities(lineage.deleteAllTargets),
            lineagePreserveIdentities: toWorktreeDeleteIdentities([target, ...lineage.descendants]),
            allowSkipConfirm: false
          }
        : {})
    }
  }
}
