import { getHeaderDragRepo } from '../../../../../../shared/sidebar-list/row-types'
import { getRenderRowKey, type RenderRow } from '../listing/render-row'
import type { GroupHeaderRow } from '../../../../../../shared/sidebar-list/row-types'
import type { ProjectHeaderDragSource, RepoDragState } from './project-header-drag-contract'
import { getProjectHeaderDragBucketKey } from './project-header-drop'
import { getRootProjectHeaderKey } from './root-project-header-drop'

export type ProjectHeaderDragShift = {
  // Rows first..last (inclusive) slide by offset; an empty range is a no-op drop over the lifted slot.
  first: number
  last: number
  offset: number
  // Top of the opened slot, where the lifted header lands.
  slotTop: number
}

function headerDepth(row: RenderRow | undefined): number | null {
  if (row?.type === 'host-header') {
    return Number.NEGATIVE_INFINITY
  }
  if (row?.type !== 'header') {
    return null
  }
  return row.repo || row.projectGroup ? (row.projectGroupDepth ?? 0) : Number.NEGATIVE_INFINITY
}

/** The lifted header rides the pointer as a copy; its own slot stays, empty, until the drop. */
export function isLiftedProjectHeader(
  drag: { canReorderRepoHeaders: boolean; repoDrag: { state: RepoDragState } },
  projectId: string | undefined,
  row: GroupHeaderRow
): boolean {
  const { state } = drag.repoDrag
  if (
    !drag.canReorderRepoHeaders ||
    state.draggingRepoId !== projectId ||
    state.landingEntry !== undefined
  ) {
    return false
  }
  return !state.source || state.source.rowKey === getRenderRowKey(row)
}

/** Marks the dragged project's row, which takes its slot at once instead of sliding there. */
export function projectHeaderRowData(
  drag: { repoDrag: { state: RepoDragState } },
  row: GroupHeaderRow
): { 'data-worktree-header-depth': number; 'data-worktree-project-drag-source'?: '' } {
  const depth = { 'data-worktree-header-depth': row.projectGroupDepth ?? 0 }
  return drag.repoDrag.state.source?.rowKey === getRenderRowKey(row)
    ? { ...depth, 'data-worktree-project-drag-source': '' }
    : depth
}

/** First row after a header's section: the next host, or a header no deeper than it. */
export function getProjectHeaderSectionEndRow(
  rows: readonly RenderRow[],
  headerRow: number
): number {
  const depth = headerDepth(rows[headerRow]) ?? Number.NEGATIVE_INFINITY
  for (let index = headerRow + 1; index < rows.length; index++) {
    const rowDepth = headerDepth(rows[index])
    if (rowDepth !== null && rowDepth <= depth) {
      return index
    }
  }
  return rows.length
}

/** Rows without the lifted header's own section, which stays folded for the drag. */
export function foldProjectHeaderDragSource<TRow extends RenderRow>(
  rows: TRow[],
  sourceRowKey: string | null
): TRow[] {
  if (sourceRowKey === null) {
    return rows
  }
  const headerRow = rows.findIndex((row) => getRenderRowKey(row) === sourceRowKey)
  if (headerRow === -1) {
    return rows
  }
  const end = getProjectHeaderSectionEndRow(rows, headerRow)
  return end <= headerRow + 1 ? rows : [...rows.slice(0, headerRow + 1), ...rows.slice(end)]
}

/** Header row of each drop entry, in the same order the drop index counts them; empty when they cannot be matched. */
export function getProjectHeaderDragEntryRows(
  rows: readonly RenderRow[],
  source: ProjectHeaderDragSource,
  entryCount: number
): number[] {
  const keys = source.rootProjectHeaderKeys
  if (keys) {
    const position = new Map(keys.map((key, index) => [key, index]))
    const entryRows = Array.from({ length: keys.length }, () => -1)
    let hostId: string | undefined
    for (const [index, row] of rows.entries()) {
      if (row.type === 'host-header') {
        hostId = row.hostId
        continue
      }
      if (row.type !== 'header') {
        continue
      }
      if (
        source.rootProjectHeaderHostId !== undefined &&
        hostId !== source.rootProjectHeaderHostId
      ) {
        continue
      }
      const key = getRootProjectHeaderKey(row)
      const entry = key === undefined ? undefined : position.get(key)
      if (entry !== undefined && entryRows[entry] === -1) {
        entryRows[entry] = index
      }
    }
    return entryRows.includes(-1) || entryRows.length !== entryCount ? [] : entryRows
  }
  const entryRows: number[] = []
  for (const [index, row] of rows.entries()) {
    const repo = row.type === 'header' ? getHeaderDragRepo(row) : undefined
    if (repo && getProjectHeaderDragBucketKey(repo) === source.bucketKey) {
      entryRows.push(index)
    }
  }
  return entryRows.length === entryCount ? entryRows : []
}

/**
 * Slides every section between the lifted slot and the drop slot by the lifted slot's height, from the unshifted
 * virtual layout, so the opened gap and the committed drop index always agree.
 */
export function computeProjectHeaderDragShift(args: {
  rows: readonly RenderRow[]
  entryRows: readonly number[]
  sourceRow: number
  dropIndex: number
  // Virtual start of a row; startOf(rows.length) is the list end.
  startOf: (rowIndex: number) => number
}): ProjectHeaderDragShift | null {
  const { rows, entryRows, sourceRow, dropIndex, startOf } = args
  const sourceEntry = entryRows.indexOf(sourceRow)
  if (sourceEntry === -1 || dropIndex < 0 || dropIndex > entryRows.length) {
    return null
  }
  const sourceEnd = getProjectHeaderSectionEndRow(rows, sourceRow)
  const slot = startOf(sourceEnd) - startOf(sourceRow)
  if (dropIndex === sourceEntry || dropIndex === sourceEntry + 1) {
    return { first: 0, last: -1, offset: 0, slotTop: startOf(sourceRow) }
  }
  if (dropIndex > sourceEntry) {
    const boundary =
      dropIndex < entryRows.length
        ? entryRows[dropIndex]!
        : getProjectHeaderSectionEndRow(rows, entryRows.at(-1)!)
    return {
      first: sourceEnd,
      last: boundary - 1,
      offset: -slot,
      slotTop: startOf(boundary) - slot
    }
  }
  const first = entryRows[dropIndex]!
  return { first, last: sourceRow - 1, offset: slot, slotTop: startOf(first) }
}
