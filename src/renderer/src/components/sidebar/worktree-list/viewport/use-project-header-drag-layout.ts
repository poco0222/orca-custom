import { useCallback, useLayoutEffect, useMemo, useState } from 'react'
import { supersedeVirtualizedScrollAnchorRestore } from '@/lib/list-interaction/virtualized-scrolling/requestVirtualizedScrollAnchorRecord'
import { getRenderRowKey, type RenderRow } from '../listing/render-row'
import type { WorktreeSidebarHeaderDrag } from '../drag/use-header-drag'
import {
  computeProjectHeaderDragShift,
  foldProjectHeaderDragSource,
  getProjectHeaderDragEntryRows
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
  virtualization: WorktreeListVirtualizer,
  scrollRef: React.RefObject<HTMLDivElement | null>
): ProjectHeaderDragLayout {
  const { state } = headerDrag.repoDrag
  const { virtualizer } = virtualization
  const { rows } = fold.props
  const virtualItems = virtualizer.getVirtualItems()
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

  useLayoutEffect(() => {
    if (!folded || !source) {
      setMinContentHeight(null)
      setSliding(false)
      return
    }
    const container = scrollRef.current
    const start = virtualizer.measurementsCache[sourceRow]?.start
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
    const frame = window.requestAnimationFrame(() => setSliding(true))
    return () => window.cancelAnimationFrame(frame)
    // Once per fold: later layout changes belong to the drag, not to the lift.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [folded])

  const entryRows = useMemo(
    () => (folded && source ? getProjectHeaderDragEntryRows(rows, source, source.entryCount) : []),
    [folded, rows, source]
  )

  // Rendered starts can carry a held scroll correction; place the gap on the rows as drawn.
  const first = virtualItems[0]
  const measuredFirst = first ? virtualizer.measurementsCache[first.index]?.start : undefined
  const heldShift = first && measuredFirst !== undefined ? first.start - measuredFirst : 0

  const shift = useMemo(() => {
    if (!folded || sourceRow === -1 || entryRows.length === 0 || state.dropIndex === null) {
      return null
    }
    const cache = virtualizer.measurementsCache
    return computeProjectHeaderDragShift({
      rows,
      entryRows,
      sourceRow,
      dropIndex: state.dropIndex,
      startOf: (index) =>
        (index >= cache.length ? (cache.at(-1)?.end ?? 0) : (cache[index]?.start ?? 0)) + heldShift
    })
    // virtualItems tracks measurement updates that the cache mutates in place.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [entryRows, folded, heldShift, rows, sourceRow, state.dropIndex, virtualItems, virtualizer])

  // The glass layer redraws only when kicked; carry it through each slide.
  const slideKey = shift ? `${shift.first}:${shift.last}:${shift.offset}` : ''
  useLayoutEffect(() => {
    scrollRef.current
      ?.querySelector('[data-worktree-sidebar-content]')
      ?.dispatchEvent(new CustomEvent('glass-tree-fold-ghost'))
  }, [scrollRef, slideKey])

  const offsetOf = useCallback(
    (rowIndex: number) =>
      shift && rowIndex >= shift.first && rowIndex <= shift.last ? shift.offset : 0,
    [shift]
  )

  return {
    offsetOf: shift ? offsetOf : NO_OFFSET,
    indicatorY: shift ? shift.slotCenter : null,
    contentProps: {
      'data-worktree-project-drag-sliding': folded && sliding ? '' : undefined,
      style: {
        height: `${virtualizer.getTotalSize()}px`,
        minHeight: (source ? minContentHeight : null) ?? undefined
      }
    }
  }
}
