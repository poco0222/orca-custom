import { supersedeVirtualizedScrollAnchorRestore } from '@/lib/list-interaction/virtualized-scrolling/requestVirtualizedScrollAnchorRecord'
import type {
  ProjectHeaderDragSession,
  ProjectHeaderDragSource
} from './project-header-drag-contract'
import { createSidebarDragPreview } from './worktree-sidebar-pointer-drag-dom'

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
// The same marks the in-place lift drew, so the app look and a theme's lift (keyed on them) carry over.
const PREVIEW_LIFT_CLASSES = ['bg-accent/80', 'ring-1', 'ring-ring/40', 'shadow-md', 'rounded-md']

/** A floating copy of a project header that follows the pointer from where it was grabbed. */
export function createProjectHeaderDragPreview(args: {
  header: HTMLElement
  pointerX: number
  pointerY: number
}): { preview: HTMLElement; offsetX: number; offsetY: number } {
  const shown = createSidebarDragPreview({
    sourceRow: args.header,
    pointerX: args.pointerX,
    pointerY: args.pointerY,
    draggedCount: 1
  })
  const { preview } = shown
  preview.setAttribute('data-worktree-sidebar-drag-preview-kind', 'project')
  // Glass header rules are scoped to the list; the copy lives in body, so it carries the scope.
  if (args.header.closest('[data-glass-tree]')) {
    preview.setAttribute('data-glass-tree', '')
  }
  const clone = preview.firstElementChild
  if (clone instanceof HTMLElement) {
    clone.classList.add(...PREVIEW_LIFT_CLASSES)
    clone.classList.remove('scale-[1.01]', 'opacity-0')
    for (const element of [clone, ...clone.querySelectorAll<HTMLElement>('*')]) {
      for (const attribute of PREVIEW_STRIPPED_ATTRIBUTES) {
        element.removeAttribute(attribute)
      }
    }
    for (const element of clone.querySelectorAll(PREVIEW_REMOVED_SELECTOR)) {
      element.remove()
    }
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
