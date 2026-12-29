import { useAppStore } from '@/store/index'
import { getWorktreeOnHostFromState } from '@/store/workspaces/selection/worktree-on-host-selector'
import { findRepoForHost } from '@/store/repos/repo-host-identity'
import {
  showNoDeletableWorkspacesToast,
  showWorkspaceListChangedToast
} from '../../worktree-list/listing/stale-workspace-list-toast'
import { getDeleteWorktreeModalTarget } from './delete-worktree-modal-data'
import { resolveSshWorkspaceForget } from './ssh-workspace-forget-resolution'
import { resolveWorktreeOperationRouteForHost } from '@/lib/workspace/ownership/worktree-operation-route'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { parseWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'
import { getWorktreeExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import {
  resolveWorktreeBatchDeleteTargets,
  toWorktreeDeleteIdentities,
  type WorktreeBatchDeleteOptions,
  type WorktreeDeleteIdentity,
  type WorktreeDeleteOptions
} from './worktree-delete-request'
import { runWorktreeDeletesInParallel } from './worktree-delete-execution'
import { collectRemovalUnsavedFiles } from '@/components/editor/save/flush/removal-unsaved-editor-files'

/** Standard Git-worktree deletion funnel; stale record/instance guards precede confirmation preferences. */
export function runWorktreeDelete(worktreeId: string, options: WorktreeDeleteOptions = {}): void {
  const state = useAppStore.getState()
  // Qualify row actions by host; an unqualified id shared by two hosts resolves to nothing, never the first copy.
  const target = getWorktreeOnHostFromState(state, worktreeId, options.expectedHostId) ?? null
  const instanceChanged =
    Object.hasOwn(options, 'expectedInstanceId') &&
    target?.instanceId !== options.expectedInstanceId
  if (!target || instanceChanged) {
    // Folder callers own another deletion route; missing Git records cannot establish that those workspaces vanished.
    if (parseWorkspaceKey(worktreeId)?.type !== 'folder') {
      showWorkspaceListChangedToast()
    }
    return
  }
  if (target.isMainWorktree) {
    const repo = findRepoForHost(state.repos, target.repoId, {
      hostId: target.hostId,
      settings: state.settings
    })
    // Git cannot remove primary checkouts; offer project removal while retaining files on disk.
    state.openModal('confirm-remove-folder', {
      repoId: target.repoId,
      displayName: repo?.displayName ?? target.displayName,
      hostId: getWorktreeExecutionHostId(target, repo ?? undefined)
    })
    return
  }
  if (target.hostId) {
    state.clearWorktreeDeleteState(worktreeId, target.hostId)
  } else {
    state.clearWorktreeDeleteState(worktreeId)
  }

  // This app's own SSH rows can only be forgotten; paired clients lack desktop SSH metadata, so their RPC must handle deletion instead.
  const matchingRepos = state.repos.filter((entry) => entry.id === target.repoId)
  const repo = target.hostId
    ? findRepoForHost(matchingRepos, target.repoId, { hostId: target.hostId })
    : matchingRepos.length === 1
      ? matchingRepos[0]
      : null
  const sshResolution = isPairedWebClientWindow()
    ? { kind: 'not-ssh' as const }
    : resolveSshWorkspaceForget({
        route: resolveWorktreeOperationRouteForHost(
          state,
          worktreeId,
          getWorktreeExecutionHostId(target, repo ?? undefined)
        ),
        sshTargetLabels: state.sshTargetLabels
      })
  if (sshResolution.kind !== 'not-ssh') {
    // Metadata-only forgetting cannot fail on registered lineage children, so skip their removal warning.
    state.openModal('forget-ssh-workspace', {
      worktreeId,
      // Why (STA-11912): a same-id replacement must not inherit this confirmation.
      worktreeDeleteIdentities: toWorktreeDeleteIdentities([target]),
      displayName: target.displayName,
      resolution: sshResolution
    })
    return
  }

  const { hasLineageChildren, modalData } = getDeleteWorktreeModalTarget(state, target)
  // Skip-confirm preferences never authorize discarding unsaved editor text.
  const skipConfirm =
    !target.taskFolderRoot &&
    (state.settings?.skipDeleteWorktreeConfirm ?? false) &&
    collectRemovalUnsavedFiles(useAppStore.getState, [target]).length === 0
  if (skipConfirm && !hasLineageChildren) {
    void runWorktreeDeletesInParallel([target])
    return
  }
  state.openModal('delete-worktree', modalData)
}

export function runWorktreeBatchDelete(
  requestedWorktrees: readonly string[] | readonly WorktreeDeleteIdentity[],
  options: WorktreeBatchDeleteOptions = {}
): boolean {
  const state = useAppStore.getState()
  const targets = resolveWorktreeBatchDeleteTargets(requestedWorktrees, (worktreeId, hostId) =>
    getWorktreeOnHostFromState(state, worktreeId, hostId)
  )
  if (!targets) {
    showWorkspaceListChangedToast()
    return false
  }

  if (targets.length === 0) {
    showNoDeletableWorkspacesToast()
    return false
  }

  for (const target of targets) {
    if (target.hostId) {
      state.clearWorktreeDeleteState(target.id, target.hostId)
    } else {
      state.clearWorktreeDeleteState(target.id)
    }
  }

  // Bulk removal can destroy multiple directories; retain explicit confirmation.
  const singleTarget = targets.length === 1 ? getDeleteWorktreeModalTarget(state, targets[0]) : null
  const skipConfirm =
    !options.forceConfirm &&
    singleTarget !== null &&
    !targets[0].taskFolderRoot &&
    !singleTarget.hasLineageChildren &&
    (state.settings?.skipDeleteWorktreeConfirm ?? false) &&
    collectRemovalUnsavedFiles(useAppStore.getState, targets).length === 0
  if (skipConfirm) {
    void runWorktreeDeletesInParallel(targets, {
      onForceDeleted: (deletedTarget) => options.onDeleted?.([deletedTarget])
    }).then((deletedTargets) => {
      if (deletedTargets.length > 0) {
        options.onDeleted?.(deletedTargets)
      }
    })
    return true
  }

  if (singleTarget) {
    state.openModal('delete-worktree', {
      ...singleTarget.modalData,
      ...(options.forceConfirm ? { allowSkipConfirm: false } : {}),
      ...(options.onDeleted ? { onDeleted: options.onDeleted } : {}),
      ...(options.forceOnConfirm === false ? { forceOnConfirm: false } : {})
    })
    return true
  }

  state.openModal('delete-worktree', {
    worktreeIds: targets.map((target) => target.id),
    worktreeDeleteIdentities: toWorktreeDeleteIdentities(targets),
    allowSkipConfirm: false,
    ...(options.onDeleted ? { onDeleted: options.onDeleted } : {}),
    ...(options.forceOnConfirm === false ? { forceOnConfirm: false } : {})
  })
  return true
}
