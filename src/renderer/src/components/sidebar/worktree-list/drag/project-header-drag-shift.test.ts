import { describe, expect, it } from 'vitest'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { getRenderRowKey, type RenderRow } from '../listing/render-row'
import {
  computeProjectHeaderDragShift,
  foldProjectHeaderDragSource,
  getProjectHeaderDragEntryRows
} from './project-header-drag-shift'

const HEADER = 40
const CHILD = 10

function repo(id: string): Repo {
  return { id, path: `/r/${id}`, displayName: id, badgeColor: '#000000', addedAt: 1 }
}

function project(id: string, children: number): RenderRow[] {
  const header: RenderRow = {
    type: 'header',
    key: `repo:${id}`,
    label: id,
    count: children,
    icon: { kind: 'project' },
    repo: repo(id)
  }
  const rows: RenderRow[] = Array.from({ length: children }, (_, index) => ({
    type: 'project-window-marker',
    key: `${id}:${index}`,
    windowKey: 'w',
    windowNumber: index,
    hostId: 'local',
    repoId: id,
    repo: undefined,
    label: id,
    worktreeRefs: []
  }))
  return [header, ...rows]
}

function startsOf(rows: readonly RenderRow[]): number[] {
  const starts = [0]
  for (const row of rows) {
    starts.push(starts.at(-1)! + (row.type === 'header' ? HEADER : CHILD))
  }
  return starts
}

describe('computeProjectHeaderDragShift', () => {
  // Every crossed row must land exactly where the committed order draws it, and the gap on the dropped header.
  it('opens the committed slot for every source and drop index', () => {
    const sizes = new Map([
      ['a', 2],
      ['b', 0],
      ['c', 3],
      ['d', 1]
    ])
    const ids = [...sizes.keys()]
    for (const sourceId of ids) {
      const unfolded = ids.flatMap((id) => project(id, sizes.get(id)!))
      const rows = foldProjectHeaderDragSource(unfolded, `hdr:repo:${sourceId}`)
      const starts = startsOf(rows)
      const entryRows = getProjectHeaderDragEntryRows(
        rows,
        { rowKey: `hdr:repo:${sourceId}`, bucketKey: 'ungrouped', entryCount: 4, viewportTop: 0 },
        4
      )
      const sourceRow = rows.findIndex(
        (row) => row.type === 'header' && row.key === `repo:${sourceId}`
      )
      for (let dropIndex = 0; dropIndex <= ids.length; dropIndex++) {
        const shift = computeProjectHeaderDragShift({
          rows,
          entryRows,
          sourceRow,
          dropIndex,
          startOf: (index) => starts[index]!
        })
        expect(shift).not.toBeNull()
        const order = ids.filter((id) => id !== sourceId)
        const sourceEntry = ids.indexOf(sourceId)
        order.splice(dropIndex > sourceEntry ? dropIndex - 1 : dropIndex, 0, sourceId)
        const committed = order.flatMap((id) =>
          id === sourceId ? project(id, 0) : project(id, sizes.get(id)!)
        )
        const committedStarts = startsOf(committed)
        const committedStartByKey = new Map(
          committed.map((row, index) => [getRenderRowKey(row), committedStarts[index]!])
        )
        rows.forEach((row, index) => {
          if (index === sourceRow) {
            return
          }
          const offset = index >= shift!.first && index <= shift!.last ? shift!.offset : 0
          expect(starts[index]! + offset).toBe(committedStartByKey.get(getRenderRowKey(row)))
        })
        expect(shift!.slotCenter).toBe(
          committedStartByKey.get(getRenderRowKey(rows[sourceRow]!))! + HEADER / 2
        )
      }
    }
  })
})
