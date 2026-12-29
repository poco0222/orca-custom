import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import { translate } from '@/i18n/i18n'
import {
  resolveWorktreeOperationRoute,
  resolveWorktreeOperationRouteForHost
} from '@/lib/workspace/ownership/worktree-operation-route'
import {
  toWorktreeRemovalTarget,
  type WorktreeRemovalTarget
} from '../../../../../../shared/worktree/removal/removal'
import { getWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import { getWorktreeOnHostFromState } from '@/store/workspaces/selection/worktree-on-host-selector'
import {
  isStillConfirmed,
  matchConfirmedWorktree,
  type ConfirmedWorktree
} from '../confirmed-worktree'
import { abandonChangedRemoval, guardConfirmedRemoval } from './confirmed-removal-dispatch'
import { getDeleteWorktreeModalTarget } from './delete-worktree-modal-data'
import { showDeleteWorktreeFailureToast } from './delete-worktree-failure-toast'
import type { WorktreeDeleteWithToastOptions } from './worktree-delete-request'
import { getDeleteStateForWorktreeHost } from './worktree-delete-state-host-match'
import { blockRemovalForUnsavedFiles } from './removal-unsaved-files'
import { leaveActiveWorktreeBeingDeleted } from '@/lib/workspace/activation/active-worktree-removal-successor'

function viewWorktreeDiff(
  worktreeId: string,
  executionHostId: WorktreeRemovalTarget['executionHostId']
): void {
  // Open Source Control without reseeding a shell in the workspace being deleted.
  activateAndRevealWorktree(worktreeId, {
    providesInitialSurface: true,
    ...(executionHostId ? { executionHostId } : {})
  })
  const state = useAppStore.getState()
  state.setRightSidebarTab('source-control')
  state.setRightSidebarOpen(true)
}

/** Unstamped rows cannot show the refused checkout is still there, so the user reviews the current one. */
function reconfirmDelete(
  confirmed: ConfirmedWorktree,
  retry: { allowFailedArchiveHook?: boolean },
  options: WorktreeDeleteWithToastOptions
): void {
  const state = useAppStore.getState()
  const current = getWorktreeOnHostFromState(state, confirmed.id, confirmed.hostId)
  if (!current) {
    abandonChangedRemoval(confirmed)
    return
  }
  // The delete state stays: its error and Force Delete are what the user is reviewing.
  state.openModal('delete-worktree', {
    ...getDeleteWorktreeModalTarget(state, current).modalData,
    allowSkipConfirm: false,
    ...(options.force === true || !retry.allowFailedArchiveHook ? {} : { forceOnConfirm: false }),
    ...(retry.allowFailedArchiveHook
      ? { archiveHookWaivedFor: getWorktreeHostIdentity(current) }
      : {}),
    onDeleted: (targets: WorktreeRemovalTarget[]) => {
      for (const deleted of targets) {
        options.onForceDeleted?.(deleted)
      }
    }
  })
}

export function runWorktreeDeleteWithToast(
  confirmed: ConfirmedWorktree,
  worktreeName: string,
  options: WorktreeDeleteWithToastOptions = {}
): Promise<boolean> {
  const target = toWorktreeRemovalTarget(confirmed)
  const worktreeId = target.id
  const deleteTarget = { id: worktreeId, hostId: target.executionHostId ?? undefined }
  const removeWorktree = useAppStore.getState().removeWorktree

  const isCurrent = (): boolean => isStillConfirmed(useAppStore.getState(), confirmed)
  const dispatch = guardConfirmedRemoval(isCurrent, options.assertBeforeDispatch)
  const removeOptions = {
    ...(options.suppressPreservedBranchToast ? { suppressPreservedBranchToast: true } : {}),
    ...(options.snapshotPruneBatchId ? { snapshotPruneBatchId: options.snapshotPruneBatchId } : {}),
    ...(options.confirmedDiscards ? { confirmedDiscards: options.confirmedDiscards } : {}),
    ...(options.archiveHookWaivedFor === getWorktreeHostIdentity(confirmed)
      ? { allowFailedArchiveHook: true }
      : {}),
    assertBeforeDispatch: dispatch.assertBeforeDispatch
  }
  const showFailureToast = (
    error: string,
    state: ReturnType<typeof getDeleteStateForWorktreeHost>
  ): void => {
    const currentState = useAppStore.getState()
    const route = target.executionHostId
      ? resolveWorktreeOperationRouteForHost(currentState, worktreeId, target.executionHostId)
      : resolveWorktreeOperationRoute(currentState, worktreeId)
    const hasKnownChanges =
      (useAppStore.getState().gitStatusByWorktree[worktreeId]?.length ?? 0) > 0
    // Only these leftovers can leave the list and still need their directory or registration removed.
    const mayBeUnlisted =
      state?.forceDeleteReason === 'orphan-directory' ||
      state?.forceDeleteReason === 'missing-registration'
    showDeleteWorktreeFailureToast({
      error,
      canForceDelete: state?.canForceDelete ?? false,
      canWaiveArchiveHook: state?.canWaiveArchiveHook === true,
      forceDeleteReason: state?.forceDeleteReason ?? null,
      lockReason: state?.lockReason ?? null,
      hasKnownChanges,
      onViewChanges: () => viewWorktreeDiff(worktreeId, target.executionHostId),
      onAlwaysForceDelete: () =>
        useAppStore.getState().updateSettingsOrThrow({ alwaysForceDeleteWorktrees: true }),
      // Waive archive-hook failure only after explicit refusal review; force alone does not imply consent.
      onDeleteAnyway: () =>
        retryFromToast({
          force: options.force === true,
          allowFailedArchiveHook: true,
          mayBeUnlisted
        }),
      // The explicit Force Delete retry may waive an unverified PTY-stop proof.
      onForceDelete: () =>
        retryFromToast({
          force: true,
          allowUnverifiedPtyStop: true,
          mayBeUnlisted,
          failedTitle: translate(
            'auto.components.sidebar.delete.worktree.flow.4f3876c0f5',
            'Force delete failed'
          ),
          withViewAction: true
        }),
      worktreeId,
      executionHostId: target.executionHostId,
      worktreeName,
      nestedRemovalTarget: route ? confirmed : undefined,
      onNestedDeleted: () => options.onForceDeleted?.(target)
    })
  }

  // Recapture focus and report completion for caller bookkeeping regardless of the waiver chosen.
  const retryFromToast = (retry: {
    force: boolean
    allowUnverifiedPtyStop?: boolean
    allowFailedArchiveHook?: boolean
    mayBeUnlisted: boolean
    failedTitle?: string
    withViewAction?: boolean
  }): void => {
    const viewAction = retry.withViewAction
      ? {
          action: {
            label: translate('auto.components.sidebar.delete.worktree.flow.7488ed8711', 'View'),
            onClick: () => viewWorktreeDiff(worktreeId, target.executionHostId)
          }
        }
      : {}
    // Retries may fail at a different gate; show its actionable toast so another refusal is not a dead end.
    const failed = (description: string): void => {
      const retryState = getDeleteStateForWorktreeHost(
        deleteTarget,
        useAppStore.getState().deleteStateByWorktreeId
      )
      if (retryState?.canForceDelete === true || retryState?.canWaiveArchiveHook === true) {
        showFailureToast(description, retryState)
        return
      }
      toast.error(
        retry.failedTitle ??
          translate(
            'auto.components.sidebar.delete.worktree.flow.ae57cbf6e4',
            'Failed to delete workspace'
          ),
        { description, ...viewAction }
      )
    }
    const match = matchConfirmedWorktree(useAppStore.getState(), confirmed)
    if (match.kind === 'unproven') {
      reconfirmDelete(confirmed, retry, options)
      return
    }
    if (match.kind === 'replaced' || (match.kind === 'missing' && !retry.mayBeUnlisted)) {
      abandonChangedRemoval(confirmed)
      return
    }
    // Why: edits made since the first attempt would close unlisted; refuse until saved or closed.
    if (blockRemovalForUnsavedFiles(useAppStore.getState, [deleteTarget], worktreeName)) {
      return
    }
    const isMissing = (): boolean =>
      matchConfirmedWorktree(useAppStore.getState(), confirmed).kind === 'missing'
    const retryDispatch = guardConfirmedRemoval(
      () => isCurrent() || (match.kind === 'missing' && isMissing()),
      options.assertBeforeDispatch
    )
    const retryRemoval = useAppStore.getState().removeWorktree(target, retry.force, {
      ...(retry.allowUnverifiedPtyStop ? { allowUnverifiedPtyStop: true } : {}),
      ...(retry.allowFailedArchiveHook ? { allowFailedArchiveHook: true } : {}),
      assertBeforeDispatch: retryDispatch.assertBeforeDispatch
    })
    leaveActiveWorktreeBeingDeleted([deleteTarget])
    retryRemoval
      .then((result) => {
        if (!result.ok) {
          if (retryDispatch.refused()) {
            abandonChangedRemoval(confirmed)
            return
          }
          failed(result.error)
          return
        }
        if (result.replacementCheckoutAtPath) {
          return
        }
        // Notify the caller so batch and Space-panel bookkeeping removes the deleted workspace.
        options.onForceDeleted?.(target)
      })
      .catch((err: unknown) => failed(err instanceof Error ? err.message : String(err)))
  }

  return removeWorktree(target, options.force === true, removeOptions)
    .then((result) => {
      if (result.ok) {
        if (result.replacementCheckoutAtPath) {
          return false
        }
        if (result.preservedBranch) {
          options.onPreservedBranch?.({
            worktreeId,
            branchName: result.preservedBranch.branchName,
            expectedHead: result.preservedBranch.head,
            ...(result.preservedBranch.hostId ? { hostId: result.preservedBranch.hostId } : {}),
            ...(result.preservedBranch.runtimeEnvironmentId
              ? { runtimeEnvironmentId: result.preservedBranch.runtimeEnvironmentId }
              : {})
          })
        }
        return true
      }
      if (dispatch.refused()) {
        abandonChangedRemoval(confirmed)
        return false
      }
      showFailureToast(
        result.error,
        getDeleteStateForWorktreeHost(deleteTarget, useAppStore.getState().deleteStateByWorktreeId)
      )
      return false
    })
    .catch((err: unknown) => {
      toast.error(
        translate(
          'auto.components.sidebar.delete.worktree.flow.ae57cbf6e4',
          'Failed to delete workspace'
        ),
        { description: err instanceof Error ? err.message : String(err) }
      )
      return false
    })
}
