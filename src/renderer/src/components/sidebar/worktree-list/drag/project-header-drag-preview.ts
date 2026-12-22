import { supersedeVirtualizedScrollAnchorRestore } from '@/lib/list-interaction/virtualized-scrolling/requestVirtualizedScrollAnchorRecord'
import type {
  ProjectHeaderDragSession,
  ProjectHeaderDragSource
} from './project-header-drag-contract'
import { createGlassLiftShell } from './worktree-drag-lift-preview'
import {
  createSidebarDragPreview,
  updateSidebarDragPreviewPosition
} from './worktree-sidebar-pointer-drag-dom'
import { getWorktreeSidebarDragGrab } from './worktree-sidebar-drag-geometry'

// The copy must not answer header, drop or glass-layer queries, nor offer the row's actions.
const PREVIEW_STRIPPED_ATTRIBUTES = [
  'role',
  'tabindex',
  'aria-label',
  'aria-expanded',
  'data-repo-header-id',
  'data-repo-header-index',
  'data-repo-header-bucket',
  'data-repo-header-section-end',
  'data-repo-header-drag-handle',
  'data-root-project-header-key',
  'data-root-project-header-host',
  'data-root-project-header-section-end',
  'data-project-group-header-id',
  'data-project-group-header-drag-handle',
  'data-workspace-status-drop-target',
  'data-workspace-pin-drop-target'
]
const PREVIEW_REMOVED_SELECTOR = '[data-repo-header-actions], [data-repo-header-action]'

/** A floating copy of a project header that follows the pointer from where it was grabbed, drawn as a lifted card is. */
export function createProjectHeaderDragPreview(args: {
  header: HTMLElement
  pointerX: number
  pointerY: number
}): { preview: HTMLElement; offsetX: number; offsetY: number; height: number } {
  const source = { sourceRow: args.header, pointerX: args.pointerX, pointerY: args.pointerY }
  const glass = args.header.closest('[data-glass-tree]') !== null
  const shown = glass
    ? createGlassLiftShell({ ...source, kind: 'project' })
    : createSidebarDragPreview({ ...source, draggedCount: 1 })
  const { preview } = shown
  for (const element of preview.querySelectorAll(PREVIEW_REMOVED_SELECTOR)) {
    element.remove()
  }
  for (const element of preview.querySelectorAll('*')) {
    for (const attribute of PREVIEW_STRIPPED_ATTRIBUTES) {
      element.removeAttribute(attribute)
    }
  }
  if (glass) {
    updateSidebarDragPreviewPosition({ ...source, ...shown })
    document.body.appendChild(preview)
  }
  return shown
}

/** Lifts the grabbed header into a pointer-following copy and records the row the list folds and hides. */
export function liftProjectHeader(
  session: ProjectHeaderDragSession,
  container: HTMLElement | null,
  pointer: { clientX: number; clientY: number }
): ProjectHeaderDragSource | null {
  if (!session.handleEl.isConnected) {
    return null
  }
  session.preview = createProjectHeaderDragPreview({
    header: session.handleEl,
    pointerX: pointer.clientX,
    pointerY: pointer.clientY
  })
  session.grab = getWorktreeSidebarDragGrab(session.preview)
  if (!container || session.rowKey === undefined) {
    return null
  }
  const row =
    session.handleEl.closest<HTMLElement>('[data-worktree-virtual-row]') ?? session.handleEl
  // Folding the lifted rows is a structural change the drag owns; a pending anchor restore must not replay over it.
  supersedeVirtualizedScrollAnchorRestore(container)
  return {
    rowKey: session.rowKey,
    bucketKey: session.bucketKey,
    rootProjectHeaderKeys: session.rootProjectHeaderKeys,
    rootProjectHeaderHostId: session.rootProjectHeaderHostId,
    entryCount: session.sidebarRepoHeaderIds.length,
    viewportTop: row.getBoundingClientRect().top - container.getBoundingClientRect().top
  }
}
