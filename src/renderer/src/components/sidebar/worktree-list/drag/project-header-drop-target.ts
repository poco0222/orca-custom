import type { ProjectHeaderDragSession } from './project-header-drag-contract'
import {
  getWorktreeSidebarBoundaryDrop,
  type WorktreeSidebarDragRect
} from './worktree-sidebar-drag-autoscroll'
import {
  getWorktreeSidebarDragReferenceY,
  getWorktreeSidebarDropAnchorId,
  resolveWorktreeSidebarDropAnchorIndex,
  shouldReevaluateWorktreeSidebarDropAnchor
} from './worktree-sidebar-drag-geometry'
import { getWorktreeSidebarClosestCenterDropIndex } from './worktree-sidebar-drop-preview'

function sourceEntryIndex(session: ProjectHeaderDragSession): number {
  return session.sidebarRepoHeaderIds.indexOf(
    session.rootProjectHeaderKeys ? `repo:${session.repo.id}` : session.repo.id
  )
}

/** Either side of the lifted header is where it came from, so dropping there moves nothing. */
export function isProjectHeaderHomeSlot(
  session: ProjectHeaderDragSession,
  dropIndex: number
): boolean {
  const sourceIndex = sourceEntryIndex(session)
  return dropIndex === sourceIndex || dropIndex === sourceIndex + 1
}

/** The entry index a project dropped on a slot ends up at, once it has left its own. */
export function getProjectHeaderLandingEntry(
  session: ProjectHeaderDragSession,
  dropIndex: number
): number {
  return dropIndex > sourceEntryIndex(session) ? dropIndex - 1 : dropIndex
}

function mountedSectionRects(
  session: ProjectHeaderDragSession,
  sourceIndex: number
): WorktreeSidebarDragRect[] {
  return session.headerRects.map((rect) => ({
    worktreeId: rect.repoId,
    groupIndex: rect.headerIndex,
    top: rect.top,
    // The lifted section folds to its header, so only the header is its slot.
    bottom:
      rect.headerIndex === sourceIndex
        ? rect.bottom
        : Math.max(rect.bottom, rect.sectionBottom ?? rect.bottom)
  }))
}

/** Picks a project's slot as a workspace drag picks a card's: by the floating copy's center, held while nothing moves. */
export function resolveProjectHeaderDropTarget(args: {
  session: ProjectHeaderDragSession
  sectionRects: readonly WorktreeSidebarDragRect[] | null
  pointerY: number
  containerTop: number
  scrollTop: number
}): { dropIndex: number; dropIndicatorY: number } | null {
  const { session, pointerY, scrollTop } = args
  const groupIds = session.sidebarRepoHeaderIds
  const sourceIndex = sourceEntryIndex(session)
  const rects = args.sectionRects ?? mountedSectionRects(session, sourceIndex)
  const first = rects[0]
  const last = rects.at(-1)
  if (!first || !last) {
    session.anchor = null
    return null
  }
  const localY = pointerY - args.containerTop + scrollTop
  const boundary = getWorktreeSidebarBoundaryDrop({
    localY,
    firstRect: first,
    lastRect: last,
    sourceGroupSize: groupIds.length
  })
  if (boundary.kind === 'outside') {
    session.anchor = null
    return null
  }
  const anchor = session.anchor ?? null
  const heldIndex =
    anchor && !shouldReevaluateWorktreeSidebarDropAnchor({ anchor, pointerY, scrollTop })
      ? resolveWorktreeSidebarDropAnchorIndex({ anchor, groupIds })
      : null
  const dropIndex =
    heldIndex ??
    (boundary.kind === 'drop'
      ? boundary.dropIndex
      : getWorktreeSidebarClosestCenterDropIndex({
          referenceY: getWorktreeSidebarDragReferenceY({
            localY,
            grab: session.grab ?? null,
            activeRect: null
          }),
          rects,
          activeIndex: sourceIndex
        }))
  session.anchor = {
    beforeWorktreeId: getWorktreeSidebarDropAnchorId({ groupIds, dropIndex }),
    pointerY,
    scrollTop
  }
  const slotTop = rects.find((rect) => rect.groupIndex === dropIndex)?.top ?? last.bottom
  return { dropIndex, dropIndicatorY: Math.max(0, slotTop - 3) }
}
