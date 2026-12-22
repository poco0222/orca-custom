import type { DragPointerSession } from './drag-pointer-match'
import type { RootProjectHeaderDrag } from './root-project-header-drop'
import type { PointerEvent, RefObject } from 'react'
import type { WorktreeSidebarDragRect } from './worktree-sidebar-drag-autoscroll'
import type {
  WorktreeSidebarDragGrab,
  WorktreeSidebarDropAnchor
} from './worktree-sidebar-drag-geometry'

import type { ProjectHeaderDragBucketKey, ProjectHeaderDragRect } from './project-header-drop'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { GroupHeaderRow } from '../../../../../../shared/sidebar-list/row-types'

/** The lifted header's row, so the list can fold its rows away and open its slot among the others. */
export type ProjectHeaderDragSource = {
  rowKey: string
  bucketKey: ProjectHeaderDragBucketKey
  rootProjectHeaderKeys?: readonly string[]
  rootProjectHeaderHostId?: string
  entryCount: number
  // Row top in the scroller's viewport at lift; a pinned header keeps it while its rows fold away.
  viewportTop: number
}

export type RepoDragState = {
  draggingRepoId: string | null
  dropIndex: number | null
  dropIndicatorY: number | null
  source?: ProjectHeaderDragSource | null
  /** After a moving drop: the entry index the saved order will give the project, held folded in its slot until then. */
  landingEntry?: number
}

export const INITIAL_REPO_DRAG_STATE: RepoDragState = {
  draggingRepoId: null,
  dropIndex: null,
  dropIndicatorY: null,
  source: null
}

export function withProjectHeaderDrop(
  prev: RepoDragState,
  draggingRepoId: string,
  drop: { dropIndex: number; dropIndicatorY: number } | null
): RepoDragState {
  const dropIndex = drop?.dropIndex ?? null
  const dropIndicatorY = drop?.dropIndicatorY ?? null
  return prev.draggingRepoId === draggingRepoId &&
    prev.dropIndex === dropIndex &&
    prev.dropIndicatorY === dropIndicatorY
    ? prev
    : { draggingRepoId, dropIndex, dropIndicatorY, source: prev.source }
}

export type UseRepoHeaderDragArgs = RootProjectHeaderDrag & {
  orderedRepoIds: string[]
  sidebarRepoHeaderIdsByBucket: ReadonlyMap<ProjectHeaderDragBucketKey, readonly string[]>
  repoById: ReadonlyMap<string, Repo>
  getLiveRepos: () => readonly Repo[]
  usesProjectGroupOrdering: boolean
  onCommitRepoOrder: (orderedIds: string[]) => void
  onCommitProjectGroupOrder: (project: Repo, projectGroupId: string | null, order: number) => void
  getScrollContainer: () => HTMLElement | null
}

export type RepoHeaderDragController = {
  state: RepoDragState
  /** The list drew the saved order with the project folded in its slot. */
  onLanded: () => void
  /** Every drop entry's section as the folded list lays it out; null until the list has folded the lifted one. */
  sectionRectsRef: RefObject<readonly WorktreeSidebarDragRect[] | null>
  onHandlePointerDown: (event: PointerEvent<HTMLElement>, repo: Repo, row?: GroupHeaderRow) => void
}

export type ProjectHeaderDragSession = DragPointerSession & {
  // Why the row, not its id: a twin on another host shares the id.
  repo: Repo
  bucketKey: ProjectHeaderDragBucketKey
  sidebarRepoHeaderIds: readonly string[]
  rootProjectHeaderKeys?: readonly string[]
  rootProjectHeaderHostId?: string
  headerRects: ProjectHeaderDragRect[]
  handleEl: HTMLElement
  startX: number
  startY: number
  latestPointerX: number
  latestPointerY: number
  promoted: boolean
  rowKey?: string
  preview?: { preview: HTMLElement; offsetX: number; offsetY: number; height: number } | null
  grab?: WorktreeSidebarDragGrab | null
  anchor?: WorktreeSidebarDropAnchor | null
}

export const PROJECT_HEADER_DRAG_THRESHOLD_PX = 4

const REPO_HEADER_DRAG_HANDLE_SELECTOR = '[data-repo-header-drag-handle]'

// Shared with project-group headers: both reuse ProjectHeaderActions markup.
export const REPO_HEADER_ACTION_SELECTOR =
  '[data-repo-header-actions], [data-repo-header-action], [data-repo-header-collapse-affordance], button, a, input, textarea, select, [contenteditable=""], [contenteditable="true"]'

export function isProjectHeaderDragHandleTarget(
  target: EventTarget | null,
  currentTarget: HTMLElement
): boolean {
  // SVG icons are Elements too; allow dragging by the project icon.
  if (!(target instanceof Element)) {
    return false
  }
  const dragHandle = target.closest(REPO_HEADER_DRAG_HANDLE_SELECTOR)
  return dragHandle !== null && currentTarget.contains(dragHandle)
}

export function isRepoHeaderActionTarget(
  target: EventTarget | null,
  currentTarget: HTMLElement
): boolean {
  // SVG action icons must not arm a header drag.
  if (!(target instanceof Element) || target === currentTarget) {
    return false
  }
  return currentTarget.contains(target) && target.closest(REPO_HEADER_ACTION_SELECTOR) !== null
}
