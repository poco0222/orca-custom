import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import type { Worktree } from '../../../../../../shared/worktree/types'
import {
  toWorktreeRemovalTarget,
  type WorktreeRemovalTarget
} from '../../../../../../shared/worktree/removal/removal'
import type { RemoveWorktreeOptions } from '@/store/slices/worktrees/teardown/worktree-removal-options'
import type { RendererRemoveWorktreeResult } from '@/store/slices/worktrees/teardown/renderer-remove-worktree-result'
import { showWorkspaceListChangedToast } from '../../worktree-list/listing/stale-workspace-list-toast'
import type { ConfirmedUnsavedDiscards } from '@/store/slices/worktrees/teardown/removed-workspace-unsaved-files'
import { getWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import { useAppStore } from '@/store'
import { isStillConfirmed, pinWorktree } from '../confirmed-worktree'
import { abandonChangedRemoval, guardConfirmedRemoval } from './confirmed-removal-dispatch'
import { leaveActiveWorktreeBeingDeleted } from '@/lib/workspace/activation/active-worktree-removal-successor'

export function runDialogForceDelete(args: {
  worktreeId: string
  currentWorktrees: readonly Worktree[]
  removeWorktree: (
    target: WorktreeRemovalTarget,
    force?: boolean,
    options?: RemoveWorktreeOptions
  ) => Promise<({ ok: true } & RendererRemoveWorktreeResult) | { ok: false; error: string }>
  closeModal: () => void
  onDeleted: ((deleted: WorktreeRemovalTarget[]) => void) | null | undefined
  confirmedDiscards: ConfirmedUnsavedDiscards
  archiveHookWaivedFor?: string
}): void {
  const { worktreeId, currentWorktrees, removeWorktree, closeModal, onDeleted } = args
  // Use the confirmed row’s host so same-path checkouts on other hosts cannot be force-deleted.
  const forceTarget = currentWorktrees.find((entry) => entry.id === worktreeId)
  if (!forceTarget) {
    // Stale confirmations must explain changed targets and close rather than leave a silent destructive button.
    showWorkspaceListChangedToast()
    closeModal()
    return
  }
  const confirmed = pinWorktree(forceTarget)
  const dispatch = guardConfirmedRemoval(() => isStillConfirmed(useAppStore.getState(), confirmed))
  // Explicit Force Delete may waive PTY-stop proof, unlike ordinary confirmed deletion.
  const deletePromise = removeWorktree(toWorktreeRemovalTarget(forceTarget), true, {
    allowUnverifiedPtyStop: true,
    confirmedDiscards: args.confirmedDiscards,
    ...(args.archiveHookWaivedFor === getWorktreeHostIdentity(forceTarget)
      ? { allowFailedArchiveHook: true }
      : {}),
    assertBeforeDispatch: dispatch.assertBeforeDispatch
  })
  leaveActiveWorktreeBeingDeleted([forceTarget])
  closeModal()
  deletePromise
    .then((result) => {
      if (!result.ok) {
        if (dispatch.refused()) {
          abandonChangedRemoval(forceTarget)
          return
        }
        toast.error(
          translate(
            'auto.components.sidebar.DeleteWorktreeDialog.42e610d6cf',
            'Force delete failed'
          ),
          {
            description: result.error
          }
        )
        return
      }
      if (result.replacementCheckoutAtPath) {
        return
      }
      onDeleted?.([toWorktreeRemovalTarget(forceTarget)])
    })
    .catch((err: unknown) => {
      toast.error(
        translate(
          'auto.components.sidebar.DeleteWorktreeDialog.4f6750ca7b',
          'Failed to delete workspace'
        ),
        {
          description: err instanceof Error ? err.message : String(err)
        }
      )
    })
}
