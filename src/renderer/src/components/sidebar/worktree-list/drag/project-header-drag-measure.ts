import {
  requestVirtualizedScrollAnchorRecord,
  supersedeVirtualizedScrollAnchorRestore
} from '@/lib/list-interaction/virtualized-scrolling/requestVirtualizedScrollAnchorRecord'
import type { ProjectHeaderDragSession } from './project-header-drag-contract'
import { measureProjectHeaderDragRects, type ProjectHeaderDragRect } from './project-header-drop'
import { measureRootProjectHeaderDragRects } from './root-project-header-drop'
import { getWorktreeSidebarDragAutoscroll } from './worktree-sidebar-drag-autoscroll'

export function measureProjectHeaderSessionRects(
  container: HTMLElement,
  session: Pick<
    ProjectHeaderDragSession,
    'bucketKey' | 'rootProjectHeaderKeys' | 'rootProjectHeaderHostId'
  >
): ProjectHeaderDragRect[] {
  return session.rootProjectHeaderKeys
    ? measureRootProjectHeaderDragRects(
        container,
        session.rootProjectHeaderKeys,
        session.rootProjectHeaderHostId
      ).map((rect) => ({ ...rect, repoId: rect.key }))
    : measureProjectHeaderDragRects(container, session.bucketKey)
}

export function autoscrollProjectHeaderDrag(
  session: ProjectHeaderDragSession,
  container: HTMLElement,
  elapsedMs: number
): void {
  const autoscroll = getWorktreeSidebarDragAutoscroll({
    point: { clientX: session.latestPointerX, clientY: session.latestPointerY },
    containerRect: container.getBoundingClientRect(),
    scrollTop: container.scrollTop,
    scrollHeight: container.scrollHeight,
    clientHeight: container.clientHeight,
    elapsedMs
  })
  if (autoscroll) {
    supersedeVirtualizedScrollAnchorRestore(container, autoscroll.scrollTop)
    container.scrollTop = autoscroll.scrollTop
    requestVirtualizedScrollAnchorRecord(container)
  }
}
