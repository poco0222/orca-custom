import { useAppStore } from '@/store'
import { showWorkspaceListChangedToast } from '../../worktree-list/listing/stale-workspace-list-toast'
import type { ConfirmedWorktree } from '../confirmed-worktree'

/** Rechecks the confirmed checkouts right before the send: a hook trust prompt can hold it for minutes. */
export function guardConfirmedRemoval(
  isStillConfirmed: () => boolean,
  assertBeforeDispatch?: () => void
): { assertBeforeDispatch: () => void; refused: () => boolean } {
  let refused = false
  return {
    assertBeforeDispatch: () => {
      if (!isStillConfirmed()) {
        refused = true
        throw new Error('The confirmed workspace changed before it could be deleted.')
      }
      assertBeforeDispatch?.()
    },
    refused: () => refused
  }
}

/** Nothing was sent, so the row must not keep a delete error or a Force Delete offer. */
export function abandonChangedRemoval(target: Pick<ConfirmedWorktree, 'id' | 'hostId'>): void {
  const state = useAppStore.getState()
  if (target.hostId) {
    state.clearWorktreeDeleteState(target.id, target.hostId)
  } else {
    state.clearWorktreeDeleteState(target.id)
  }
  showWorkspaceListChangedToast()
}
