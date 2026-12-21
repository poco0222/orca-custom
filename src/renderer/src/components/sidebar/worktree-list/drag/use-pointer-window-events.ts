import { useEffect } from 'react'
import type { WorktreeDragRuntime } from './use-runtime'
import type {
  WorktreeDropCommitContext,
  WorktreeStatusDropAtIndexArgs
} from './drop-commit-context'
import { commitWorktreePointerDrop } from './pointer-commit'
import type { WorktreePointerDrag } from './row-state'
import { releaseWorktreePointerDragLift } from './worktree-drag-lift'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import {
  matchesDragPointerEnd,
  matchesDragPointerMove,
  trackIndependentPenContacts
} from './drag-pointer-match'

const SIDEBAR_POINTER_DRAG_THRESHOLD_PX = 4

// Capture move/up/cancel on window because drags escape their starting row.
export function useWorktreePointerDragWindowEvents(args: {
  ctx: WorktreeDropCommitContext
  runtime: WorktreeDragRuntime
  beginWorktreePointerDrag: (drag: WorktreePointerDrag) => void
  scheduleWorktreePointerDragFrame: (drag: WorktreePointerDrag) => void
  onWorkspaceBoardDragPreviewCommit: () => void
  onDropWorktreesOnWorkspaceBoard: (dropArgs: WorktreeStatusDropAtIndexArgs) => void
}): void {
  const {
    ctx,
    beginWorktreePointerDrag,
    scheduleWorktreePointerDragFrame,
    onWorkspaceBoardDragPreviewCommit,
    onDropWorktreesOnWorkspaceBoard
  } = args
  const { worktreePointerDragRef, suppressWorktreeClickUntilRef, clearWorktreeDrag } = args.runtime

  useEffect(() => {
    // A press cancelled while held (Esc, blur) still ends in a release over the card; that click must not act.
    let abandonedPointerId: number | null = null
    const abandon = (): void => {
      const drag = worktreePointerDragRef.current
      if (!drag) {
        return
      }
      abandonedPointerId = drag.lift || drag.active ? drag.pointerId : null
      clearWorktreeDrag()
    }
    // A new press is its own gesture: only the click of the release that ended the last one is swallowed.
    const handlePointerDown = (): void => {
      abandonedPointerId = null
      suppressWorktreeClickUntilRef.current = 0
    }

    const handlePointerMove = (event: PointerEvent): void => {
      const drag = worktreePointerDragRef.current
      if (!drag || !matchesDragPointerMove(drag, event)) {
        return
      }
      drag.currentX = event.clientX
      drag.currentY = event.clientY
      if (!drag.active) {
        const distance = Math.hypot(drag.currentX - drag.startX, drag.currentY - drag.startY)
        if (distance < SIDEBAR_POINTER_DRAG_THRESHOLD_PX) {
          return
        }
        beginWorktreePointerDrag(drag)
      }
      event.preventDefault()
      event.stopPropagation()
      scheduleWorktreePointerDragFrame(drag)
    }

    const handlePointerUp = (event: PointerEvent): void => {
      const drag = worktreePointerDragRef.current
      if (!drag && abandonedPointerId === event.pointerId) {
        abandonedPointerId = null
        suppressWorktreeClickUntilRef.current = window.performance.now() + 500
        return
      }
      if (!drag || !matchesDragPointerEnd(drag, event)) {
        return
      }
      drag.currentX = event.clientX
      drag.currentY = event.clientY
      if (!drag.active) {
        if (drag.lift) {
          // A still hold folded the card; letting go unfolds it, and its click must not fold or open it again.
          suppressWorktreeClickUntilRef.current = window.performance.now() + 500
        }
        releaseWorktreePointerDragLift(drag)
        worktreePointerDragRef.current = null
        return
      }
      event.preventDefault()
      event.stopPropagation()
      // However long the drag, the release's click (on the card when dropped back over it) must not toggle it.
      suppressWorktreeClickUntilRef.current = window.performance.now() + 500
      commitWorktreePointerDrop({
        event,
        drag,
        ctx,
        onWorkspaceBoardDragPreviewCommit,
        onDropWorktreesOnWorkspaceBoard
      })
    }

    const handlePointerCancel = (event: PointerEvent): void => {
      const drag = worktreePointerDragRef.current
      if (!drag || !matchesDragPointerEnd(drag, event)) {
        return
      }
      clearWorktreeDrag()
    }

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || !worktreePointerDragRef.current) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      abandon()
    }

    addAppKeyListener('keydown', handleKeyDown)
    window.addEventListener('blur', abandon)
    window.addEventListener('pointerdown', handlePointerDown, { capture: true })
    const stopTrackingPenContacts = trackIndependentPenContacts(
      () => worktreePointerDragRef.current
    )
    window.addEventListener('pointermove', handlePointerMove, { capture: true })
    window.addEventListener('pointerup', handlePointerUp, { capture: true })
    window.addEventListener('pointercancel', handlePointerCancel, { capture: true })
    return () => {
      removeAppKeyListener('keydown', handleKeyDown)
      window.removeEventListener('blur', abandon)
      window.removeEventListener('pointerdown', handlePointerDown, { capture: true })
      stopTrackingPenContacts()
      window.removeEventListener('pointermove', handlePointerMove, { capture: true })
      window.removeEventListener('pointerup', handlePointerUp, { capture: true })
      window.removeEventListener('pointercancel', handlePointerCancel, { capture: true })
    }
  }, [
    beginWorktreePointerDrag,
    clearWorktreeDrag,
    ctx,
    onDropWorktreesOnWorkspaceBoard,
    onWorkspaceBoardDragPreviewCommit,
    scheduleWorktreePointerDragFrame,
    suppressWorktreeClickUntilRef,
    worktreePointerDragRef
  ])
}
