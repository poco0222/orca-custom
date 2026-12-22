import { supersedeVirtualizedScrollAnchorRestore } from '@/lib/list-interaction/virtualized-scrolling/requestVirtualizedScrollAnchorRecord'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { flushSync } from 'react-dom'
import { animateSectionToggle } from '../rows/animate-section-toggle'
import {
  autoscrollProjectHeaderDrag,
  measureProjectHeaderSessionRects
} from './project-header-drag-measure'
import {
  getProjectHeaderLandingEntry,
  isProjectHeaderHomeSlot,
  resolveProjectHeaderDropTarget
} from './project-header-drop-target'
import { commitProjectHeaderDragDrop } from './project-header-drag-commit'
import {
  INITIAL_REPO_DRAG_STATE,
  PROJECT_HEADER_DRAG_THRESHOLD_PX,
  withProjectHeaderDrop,
  type ProjectHeaderDragSession,
  type RepoDragState,
  type RepoHeaderDragController,
  type UseRepoHeaderDragArgs
} from './project-header-drag-contract'
import { createProjectHeaderDragSession } from './project-header-drag-start'
import type { WorktreeSidebarDragRect } from './worktree-sidebar-drag-autoscroll'
import { hasPointerBeenReleased } from './header-drag-pointer-release'
import { attachDragPointerWindowListeners } from './drag-pointer-match'
import { swallowHeldPressClick, swallowNextClickOnDragHandle } from './header-drag-click-swallow'
import { useHeaderDragBodyCursor } from './header-drag-body-cursor'
import { dropProjectOutsideWindow } from './sidebar-window-drop'
import { liftProjectHeader } from './project-header-drag-preview'
import { updateSidebarDragPreviewPosition } from './worktree-sidebar-pointer-drag-dom'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { GroupHeaderRow } from '../../../../../../shared/sidebar-list/row-types'
import { getRenderRowKey } from '../listing/render-row'

import { useProjectHeaderDragEscape } from './use-project-header-drag-escape'
import { useProjectHeaderLanding } from './use-project-header-landing'

// Virtualized rows can unmount during drag; pointer events and cached header geometry avoid stale drop targets.

export function useRepoHeaderDrag({
  orderedRepoIds,
  sidebarRepoHeaderIdsByBucket,
  repoById,
  getLiveRepos,
  usesProjectGroupOrdering,
  onCommitRepoOrder,
  onCommitProjectGroupOrder,
  rootProjectHeaderKeys,
  onCommitRootProjectOrder,
  getScrollContainer
}: UseRepoHeaderDragArgs): RepoHeaderDragController {
  const [state, setState] = useState<RepoDragState>(INITIAL_REPO_DRAG_STATE)
  const [sessionArmed, setSessionArmed] = useState(false)
  const latestDropIndexRef = useRef<number | null>(null)
  latestDropIndexRef.current = state.dropIndex
  const orderedIdsRef = useRef(orderedRepoIds)
  orderedIdsRef.current = orderedRepoIds
  const sidebarRepoHeaderIdsByBucketRef = useRef(sidebarRepoHeaderIdsByBucket)
  sidebarRepoHeaderIdsByBucketRef.current = sidebarRepoHeaderIdsByBucket
  const repoByIdRef = useRef(repoById)
  repoByIdRef.current = repoById
  const usesProjectGroupOrderingRef = useRef(usesProjectGroupOrdering)
  usesProjectGroupOrderingRef.current = usesProjectGroupOrdering
  const onCommitRepoOrderRef = useRef(onCommitRepoOrder)
  onCommitRepoOrderRef.current = onCommitRepoOrder
  // Read once: callers pass a stable store reader.
  const getLiveReposRef = useRef(getLiveRepos)
  const onCommitProjectGroupOrderRef = useRef(onCommitProjectGroupOrder)
  onCommitProjectGroupOrderRef.current = onCommitProjectGroupOrder
  const rootDragRef = useRef({ rootProjectHeaderKeys, onCommitRootProjectOrder })
  useLayoutEffect(() => {
    rootDragRef.current = { rootProjectHeaderKeys, onCommitRootProjectOrder }
  }, [rootProjectHeaderKeys, onCommitRootProjectOrder])
  const getContainerRef = useRef(getScrollContainer)
  getContainerRef.current = getScrollContainer
  const autoscrollLastFrameTimeRef = useRef<number | null>(null)
  const autoscrollFrameIdRef = useRef<number | null>(null)

  const dragSessionRef = useRef<ProjectHeaderDragSession | null>(null)
  const sectionRectsRef = useRef<readonly WorktreeSidebarDragRect[] | null>(null)

  const refreshHeaderRects = useCallback(() => {
    const container = getContainerRef.current()
    const session = dragSessionRef.current
    if (container && session) {
      session.headerRects = measureProjectHeaderSessionRects(container, session)
    }
  }, [])

  const computeDrop = useCallback(
    (pointerY: number): { dropIndex: number; dropIndicatorY: number } | null => {
      const session = dragSessionRef.current
      const container = getContainerRef.current()
      if (!session || !container) {
        return null
      }
      return resolveProjectHeaderDropTarget({
        session,
        sectionRects: sectionRectsRef.current,
        pointerY,
        containerTop: container.getBoundingClientRect().top,
        scrollTop: container.scrollTop
      })
    },
    []
  )

  const applyDrop = useCallback(
    (repoId: string, drop: { dropIndex: number; dropIndicatorY: number } | null) => {
      latestDropIndexRef.current = drop?.dropIndex ?? null
      setState((prev) => withProjectHeaderDrop(prev, repoId, drop))
    },
    []
  )

  const cancelAutoscroll = useCallback(() => {
    if (autoscrollFrameIdRef.current !== null) {
      window.cancelAnimationFrame(autoscrollFrameIdRef.current)
      autoscrollFrameIdRef.current = null
    }
    autoscrollLastFrameTimeRef.current = null
  }, [])

  const settle = useCallback(() => {
    setState(INITIAL_REPO_DRAG_STATE)
    setSessionArmed(false)
  }, [])
  const landing = useProjectHeaderLanding(getScrollContainer, settle)

  const endDrag = useCallback(
    (commit: boolean) => {
      cancelAutoscroll()
      const session = dragSessionRef.current
      if (!session) {
        return
      }
      try {
        session.handleEl.releasePointerCapture(session.pointerId)
      } catch {
        // Pointer cancellation or unmount may already have released capture.
      }
      session.preview?.preview.remove()
      session.preview = null
      if (session.promoted) {
        swallowNextClickOnDragHandle(session.handleEl)
      }
      const dropIndex = commit && session.promoted ? latestDropIndexRef.current : null
      const sidebarDropIndex =
        dropIndex === null || isProjectHeaderHomeSlot(session, dropIndex) ? null : dropIndex
      dragSessionRef.current = null
      if (sidebarDropIndex === null) {
        if (session.promoted) {
          // Nothing moved: the rows unfold under their header and the others slide back.
          supersedeVirtualizedScrollAnchorRestore(getContainerRef.current())
          animateSectionToggle({ currentTarget: session.handleEl }, true, () => flushSync(settle))
        } else {
          settle()
        }
        return
      }
      if (sectionRectsRef.current && session.rowKey !== undefined) {
        landing.begin(session.rowKey)
        const landingEntry = getProjectHeaderLandingEntry(session, sidebarDropIndex)
        setState((prev) => ({ ...prev, dropIndicatorY: null, landingEntry }))
        setSessionArmed(false)
      } else {
        settle()
      }

      commitProjectHeaderDragDrop({
        session,
        sidebarDropIndex,
        onCommitRootProjectOrder: rootDragRef.current.onCommitRootProjectOrder,
        orderedRepoIds: orderedIdsRef.current,
        repoById: repoByIdRef.current,
        liveRepos: getLiveReposRef.current(),
        usesProjectGroupOrdering: usesProjectGroupOrderingRef.current,
        onCommitRepoOrder: onCommitRepoOrderRef.current,
        onCommitProjectGroupOrder: onCommitProjectGroupOrderRef.current
      })
      // The drop lands where its slot was drawn; the new order must not replay an anchor taken on the lifted row.
      supersedeVirtualizedScrollAnchorRestore(getContainerRef.current())
    },
    [cancelAutoscroll, landing, settle]
  )

  const isLifted = useCallback(() => dragSessionRef.current?.promoted === true, [])
  const cancelDrag = useCallback(() => {
    const session = dragSessionRef.current
    endDrag(false)
    if (session?.promoted) {
      swallowHeldPressClick(session.handleEl)
    }
  }, [endDrag])
  useProjectHeaderDragEscape(sessionArmed, isLifted, cancelDrag)

  const runAutoscrollFrame = useCallback(
    function runFrame(frameTime: number) {
      autoscrollFrameIdRef.current = null
      const session = dragSessionRef.current
      const container = getContainerRef.current()
      if (!session?.promoted || !container) {
        cancelAutoscroll()
        return
      }

      const previousFrameTime = autoscrollLastFrameTimeRef.current ?? frameTime
      autoscrollLastFrameTimeRef.current = frameTime
      autoscrollProjectHeaderDrag(session, container, frameTime - previousFrameTime)
      // The lifted section folds after promotion; re-read headers so a still pointer drops on the folded layout.
      refreshHeaderRects()

      applyDrop(session.repo.id, computeDrop(session.latestPointerY))

      autoscrollFrameIdRef.current = window.requestAnimationFrame(runFrame)
    },
    [applyDrop, cancelAutoscroll, computeDrop, refreshHeaderRects]
  )

  const ensureAutoscroll = useCallback(() => {
    if (autoscrollFrameIdRef.current !== null) {
      return
    }
    autoscrollLastFrameTimeRef.current = null
    autoscrollFrameIdRef.current = window.requestAnimationFrame(runAutoscrollFrame)
  }, [runAutoscrollFrame])

  useEffect(() => {
    if (!sessionArmed) {
      return
    }
    const detachListeners = attachDragPointerWindowListeners({
      getSession: () => dragSessionRef.current,
      onMove: (session, e) => {
        if (hasPointerBeenReleased(e)) {
          endDrag(false)
          return
        }
        session.latestPointerX = e.clientX
        session.latestPointerY = e.clientY
        if (!session.promoted) {
          const distance = Math.hypot(e.clientX - session.startX, e.clientY - session.startY)
          if (distance < PROJECT_HEADER_DRAG_THRESHOLD_PX) {
            return
          }
          session.promoted = true
          // Virtualization may detach headers; global listeners keep dragging alive without capture.
          if (session.handleEl.isConnected) {
            try {
              session.handleEl.setPointerCapture(session.pointerId)
            } catch {}
          }
          refreshHeaderRects()
          const source = liftProjectHeader(session, getContainerRef.current(), e)
          // The lifted section folds as a header click folds it, so the rows below glide up instead of jumping.
          animateSectionToggle({ currentTarget: session.handleEl }, false, () =>
            flushSync(() =>
              setState({
                draggingRepoId: session.repo.id,
                dropIndex: null,
                dropIndicatorY: null,
                source
              })
            )
          )
        }
        if (session.preview) {
          updateSidebarDragPreviewPosition({
            ...session.preview,
            pointerX: e.clientX,
            pointerY: e.clientY
          })
        }
        refreshHeaderRects()
        applyDrop(session.repo.id, computeDrop(e.clientY))
        ensureAutoscroll()
      },
      onEnd: (commit, event) => {
        const session = dragSessionRef.current
        const moved = commit && session?.promoted && dropProjectOutsideWindow(event, session.repo)
        endDrag(commit && !moved)
      },
      onCancel: cancelDrag
    })
    return () => {
      detachListeners()
      cancelAutoscroll()
    }
  }, [
    applyDrop,
    cancelAutoscroll,
    cancelDrag,
    computeDrop,
    endDrag,
    ensureAutoscroll,
    refreshHeaderRects,
    sessionArmed
  ])

  useHeaderDragBodyCursor(state.draggingRepoId !== null && state.landingEntry === undefined)

  useEffect(() => () => dragSessionRef.current?.preview?.preview.remove(), [])

  const onHandlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLElement>, repo: Repo, row?: GroupHeaderRow) => {
      if (landing.isLanding()) {
        return
      }
      const session = createProjectHeaderDragSession({
        event,
        repo,
        rootProjectHeaderKeys: rootDragRef.current.rootProjectHeaderKeys,
        sidebarRepoHeaderIdsByBucket: sidebarRepoHeaderIdsByBucketRef.current,
        getScrollContainer: getContainerRef.current
      })
      if (!session) {
        return
      }
      session.rowKey = row && getRenderRowKey(row)
      dragSessionRef.current = session
      setSessionArmed(true)
    },
    [landing]
  )

  return { state, sectionRectsRef, onLanded: landing.finish, onHandlePointerDown }
}
