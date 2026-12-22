import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { VirtualItem } from '@tanstack/react-virtual'
import { supersedeVirtualizedScrollAnchorRestore } from '@/lib/list-interaction/virtualized-scrolling/requestVirtualizedScrollAnchorRecord'
import { getRenderRowKey, type RenderRow } from '../listing/render-row'
import type { WorktreeSidebarHeaderDrag } from '../drag/use-header-drag'
import {
  computeProjectHeaderDragShift,
  foldProjectHeaderDragSource,
  getProjectHeaderDragEntryRows,
  getProjectHeaderSectionEndRow
} from '../drag/project-header-drag-shift'
import type { WorktreeListVirtualizer } from './use-virtualizer'

const NO_OFFSET = (): number => 0

export type ProjectHeaderDragFold<TProps> = {
  props: TProps
  foldedRowKey: string | null
  setFoldedRowKey: (rowKey: string | null) => void
}

/** Props for the list while a project header is lifted: its own rows fold away until the drop or cancel. */
export function useProjectHeaderDragFold<TProps extends { rows: TRow[] }, TRow extends RenderRow>(
  props: TProps
): ProjectHeaderDragFold<TProps> {
  const [foldedRowKey, setFoldedRowKey] = useState<string | null>(null)
  const rows = useMemo(
    () => foldProjectHeaderDragSource(props.rows, foldedRowKey),
    [props.rows, foldedRowKey]
  )
  const folded = useMemo(() => (rows === props.rows ? props : { ...props, rows }), [props, rows])
  return { props: folded, foldedRowKey, setFoldedRowKey }
}

/** One render's read of the virtualizer; the instance mutates in place, so only its uncompiled owner may read it. */
export type ProjectHeaderDragGeometry = {
  virtualItems: readonly VirtualItem[]
  /** Read after virtualItems: the virtualizer swaps in a new cache whenever a row is remeasured. */
  measurements: readonly VirtualItem[]
  totalSize: number
}

export function readProjectHeaderDragGeometry(
  virtualizer: WorktreeListVirtualizer['virtualizer']
): ProjectHeaderDragGeometry {
  // getVirtualItems first: it refreshes the measurements cache read next.
  const virtualItems = virtualizer.getVirtualItems()
  return {
    virtualItems,
    measurements: virtualizer.measurementsCache,
    totalSize: virtualizer.getTotalSize()
  }
}

export type ProjectHeaderDragLayout = {
  offsetOf: (rowIndex: number) => number
  indicatorY: number | null
  contentProps: {
    'data-worktree-project-drag-sliding'?: ''
    style: React.CSSProperties
  }
}

/**
 * Keeps a lifted header where it was grabbed while its rows fold (a pinned header too), then opens its slot among
 * the sections it crosses.
 */
export function useProjectHeaderDragLayout(
  headerDrag: Pick<WorktreeSidebarHeaderDrag, 'canReorderRepoHeaders' | 'repoDrag'>,
  fold: ProjectHeaderDragFold<{ rows: readonly RenderRow[] }>,
  geometry: ProjectHeaderDragGeometry,
  scrollRef: React.RefObject<HTMLDivElement | null>
): ProjectHeaderDragLayout {
  const { state } = headerDrag.repoDrag
  const { virtualItems, measurements, totalSize } = geometry
  const { rows } = fold.props
  const source = headerDrag.canReorderRepoHeaders ? (state.source ?? null) : null
  const liftedRowKey = source?.rowKey ?? null
  const { setFoldedRowKey } = fold
  useLayoutEffect(() => {
    setFoldedRowKey(liftedRowKey)
  }, [liftedRowKey, setFoldedRowKey])
  const folded = source !== null && fold.foldedRowKey === source.rowKey
  const [minContentHeight, setMinContentHeight] = useState<number | null>(null)
  // Rows slide only once the fold has settled, so the fold itself never animates against a scroll fix.
  const [sliding, setSliding] = useState(false)
  const sourceRow = useMemo(
    () => (folded ? rows.findIndex((row) => getRenderRowKey(row) === source.rowKey) : -1),
    [folded, rows, source]
  )

  // Once per fold: later layout changes belong to the drag, not to the lift.
  const anchoredRowKey = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!folded || !source) {
      anchoredRowKey.current = null
      return
    }
    if (anchoredRowKey.current === source.rowKey) {
      return
    }
    anchoredRowKey.current = source.rowKey
    const container = scrollRef.current
    const start = measurements[sourceRow]?.start
    if (container && start !== undefined) {
      const target = Math.max(0, start - source.viewportTop)
      if (Math.abs(target - container.scrollTop) > 0.5) {
        // Reserve height first so the browser cannot clamp the kept position at a shorter list's end.
        const reserve = target + container.clientHeight
        const content = container.querySelector<HTMLElement>('[data-worktree-sidebar-content]')
        if (content) {
          content.style.minHeight = `${reserve}px`
        }
        setMinContentHeight(reserve)
        supersedeVirtualizedScrollAnchorRestore(container, target)
        container.scrollTop = target
      }
    }
  }, [folded, measurements, scrollRef, source, sourceRow])

  useLayoutEffect(() => {
    if (!folded) {
      setMinContentHeight(null)
      setSliding(false)
      return
    }
    const frame = window.requestAnimationFrame(() => setSliding(true))
    return () => window.cancelAnimationFrame(frame)
  }, [folded])

  const entryRows = useMemo(
    () => (folded && source ? getProjectHeaderDragEntryRows(rows, source, source.entryCount) : []),
    [folded, rows, source]
  )

  // Rendered starts can carry a held scroll correction; place the gap on the rows as drawn.
  const first = virtualItems[0]
  const measuredFirst = first ? measurements[first.index]?.start : undefined
  const heldShift = first && measuredFirst !== undefined ? first.start - measuredFirst : 0

  // The saved order now draws the dropped project in its slot, so nothing needs shifting any more.
  const { landingEntry } = state
  const landed =
    landingEntry !== undefined &&
    sourceRow !== -1 &&
    entryRows.filter((row) => row < sourceRow).length === landingEntry
  const { onLanded } = headerDrag.repoDrag
  useLayoutEffect(() => {
    if (landed) {
      onLanded()
    }
  }, [landed, onLanded])

  const startOf = useCallback(
    (index: number) =>
      (index >= measurements.length
        ? (measurements.at(-1)?.end ?? 0)
        : (measurements[index]?.start ?? 0)) + heldShift,
    [heldShift, measurements]
  )

  const shift = useMemo(() => {
    if (
      !folded ||
      landed ||
      sourceRow === -1 ||
      entryRows.length === 0 ||
      state.dropIndex === null
    ) {
      return null
    }
    return computeProjectHeaderDragShift({
      rows,
      entryRows,
      sourceRow,
      dropIndex: state.dropIndex,
      startOf
    })
  }, [entryRows, folded, landed, rows, sourceRow, startOf, state.dropIndex])

  // The drop hit-tests the measured sections, mounted or not, that the shift above moves.
  const { sectionRectsRef } = headerDrag.repoDrag
  useLayoutEffect(() => {
    sectionRectsRef.current =
      entryRows.length === 0
        ? null
        : entryRows.map((row, groupIndex) => ({
            worktreeId: getRenderRowKey(rows[row]!),
            groupIndex,
            top: startOf(row),
            bottom: startOf(getProjectHeaderSectionEndRow(rows, row))
          }))
  }, [entryRows, rows, sectionRectsRef, startOf])

  // The glass layer redraws only when kicked; carry it through each slide.
  const slideKey = shift ? `${shift.first}:${shift.last}:${shift.offset}` : ''
  useLayoutEffect(() => {
    scrollRef.current
      ?.querySelector('[data-worktree-sidebar-content]')
      ?.dispatchEvent(new CustomEvent('glass-tree-fold-ghost'))
  }, [scrollRef, slideKey])

  const offsetOf = useCallback(
    (rowIndex: number) => {
      if (!shift) {
        return 0
      }
      // Dropped, not yet saved: the project itself shows in the opened slot.
      if (rowIndex === sourceRow && landingEntry !== undefined) {
        return shift.slotTop - startOf(sourceRow)
      }
      return rowIndex >= shift.first && rowIndex <= shift.last ? shift.offset : 0
    },
    [landingEntry, shift, sourceRow, startOf]
  )

  return {
    offsetOf: shift ? offsetOf : NO_OFFSET,
    // The line sits on the opened slot's top edge, as it does for a workspace.
    indicatorY: shift ? Math.max(0, shift.slotTop - 3) : null,
    contentProps: {
      'data-worktree-project-drag-sliding': folded && sliding ? '' : undefined,
      style: {
        height: `${totalSize}px`,
        minHeight: (source ? minContentHeight : null) ?? undefined
      }
    }
  }
}
