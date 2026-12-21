import { flushSync } from 'react-dom'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { holdWorktreeAgentListCollapsed } from '../../workspace-card/activity/worktree-card-agents-expansion-state'

/** A still press this long on an open card folds its agent list before the drag starts. */
const WORKTREE_LIFT_HOLD_MS = 200
// Once the card follows the pointer, whatever is left of the fold finishes this quickly.
const LIFT_FOLD_FAST_MS = 140
const LIFT_FOLD_EASE = 'cubic-bezier(0.33, 0, 0.2, 1)'
// Longer than the slowest list unfold (the glass tree's 280ms).
const LIFT_UNFOLD_SETTLE_MS = 360
export const LIFTED_ATTR = 'data-worktree-drag-lifted'
const GRID_SELECTOR = '.compact-agent-expansion-grid'
const MODIFIER_KEYS = ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const

export type WorktreeDragLift = {
  /** Finishes a fold still under way in the short lift time. */
  hurry: () => void
  /** Unfolds the card again; `sync` false when React cannot flush (unmount). */
  restore: (sync?: boolean) => void
}

function ownSurface(row: HTMLElement): HTMLElement | null {
  return row.querySelector<HTMLElement>('[data-worktree-card-surface]')
}

export function rootGrid(row: HTMLElement): HTMLElement | null {
  return ownSurface(row)?.querySelector<HTMLElement>(GRID_SELECTOR) ?? null
}

// The drawn height, not the track: mid-fold the fr track can be shorter than the box Chrome lays out for it.
export function gridPx(grid: HTMLElement): number {
  return grid.getBoundingClientRect().height
}

function reducedMotion(): boolean {
  return (
    document.documentElement.hasAttribute('data-reduce-effects') ||
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  )
}

/** Only an open glass card folds on lift: the press that folds it by click would otherwise do so. */
function canFoldOnLift(
  row: HTMLElement,
  event: Pick<PointerEvent, (typeof MODIFIER_KEYS)[number]>
): boolean {
  if (MODIFIER_KEYS.some((key) => event[key]) || !row.closest('[data-glass-tree]')) {
    return false
  }
  return (
    ownSurface(row)?.querySelector("[data-worktree-agent-mark-stack][aria-expanded='true']") != null
  )
}

function runFold(grid: HTMLElement, ms: number): void {
  // Restart from where the running fold is, so a mid-fold lift never snaps or stalls half open.
  const from = gridPx(grid)
  grid.style.transition = 'none'
  grid.style.gridTemplateRows = `${from}px`
  void grid.offsetHeight
  grid.style.transition = ms > 0 ? `grid-template-rows ${ms}ms ${LIFT_FOLD_EASE}` : 'none'
  grid.style.gridTemplateRows = '0px'
}

/** Folds the card's agent list in place, temporarily, keeping the list's end from pulling the scroll up. */
export function foldWorktreeCardForLift(args: {
  row: HTMLElement
  worktreeId: string
  executionHostId: ExecutionHostId | undefined
  fast: boolean
}): WorktreeDragLift {
  const { row } = args
  const scroller = row.closest<HTMLElement>('[data-worktree-sidebar]')
  const content = row.closest<HTMLElement>('[data-worktree-sidebar-content]')
  let reserved = ''
  if (scroller && content && !content.style.minHeight) {
    reserved = `${scroller.scrollTop + scroller.clientHeight}px`
    content.style.minHeight = reserved
  }
  let release: (() => void) | null = null
  flushSync(() => {
    release = holdWorktreeAgentListCollapsed(args.worktreeId, args.executionHostId)
  })
  const reduced = reducedMotion()
  const grid = rootGrid(row)
  if (grid && (args.fast || reduced)) {
    runFold(grid, reduced ? 0 : LIFT_FOLD_FAST_MS)
  }
  let restored = false
  return {
    hurry: () => {
      const current = rootGrid(row)
      if (!restored && current && !current.style.gridTemplateRows && gridPx(current) > 0.5) {
        runFold(current, reduced ? 0 : LIFT_FOLD_FAST_MS)
      }
    },
    restore: (sync = true) => {
      if (restored) {
        return
      }
      restored = true
      const current = rootGrid(row)
      const held = current?.style.gridTemplateRows ? current : null
      // Unfold from the height reached, as a fraction of the open list, so the class transition picks up from there.
      let fraction = 0
      if (held) {
        const open = held.querySelector<HTMLElement>(
          '.compact-agent-expansion-content'
        )?.offsetHeight
        fraction = open ? Math.min(1, gridPx(held) / open) : 0
      }
      if (sync) {
        flushSync(() => release?.())
      } else {
        release?.()
      }
      if (held) {
        held.style.transition = 'none'
        held.style.gridTemplateRows = `${fraction}fr`
        void held.offsetHeight
        held.style.removeProperty('transition')
        held.style.removeProperty('grid-template-rows')
      }
      if (reserved && content) {
        // Kept through the unfold, which would otherwise start shorter than the scroll it must keep.
        window.setTimeout(
          () => {
            if (content.style.minHeight === reserved) {
              content.style.minHeight = ''
            }
          },
          reduced ? 0 : LIFT_UNFOLD_SETTLE_MS
        )
      }
    }
  }
}

/** Ends a press or drag's lift: cancels a pending fold, unfolds the card and shows its row again. */
export function releaseWorktreePointerDragLift(
  drag: { liftTimer?: number | null; lift?: WorktreeDragLift | null; sourceRow: HTMLElement },
  sync = true
): void {
  if (drag.liftTimer != null) {
    window.clearTimeout(drag.liftTimer)
    drag.liftTimer = null
  }
  drag.lift?.restore(sync)
  drag.lift = null
  drag.sourceRow.style.removeProperty('opacity')
  drag.sourceRow.style.removeProperty('transition')
}

/** The height the card will have once its running fold ends; the drop hit-test centres on it. */
export function liftedWorktreeRowHeight(row: HTMLElement): number {
  const height = row.getBoundingClientRect().height
  const grid = rootGrid(row)
  return grid?.style.gridTemplateRows === '0px' ? height - gridPx(grid) : height
}

type LiftHold = {
  liftTimer?: number | null
  lift?: WorktreeDragLift | null
  active: boolean
  sourceRow: HTMLElement
  worktreeId: string
  executionHostId?: ExecutionHostId
}

/** Arms the still-press fold of an open card; null when this press cannot fold. */
export function armWorktreeLiftHold(
  row: HTMLElement,
  event: Pick<PointerEvent, (typeof MODIFIER_KEYS)[number]>,
  current: () => LiftHold | null
): number | null {
  if (!canFoldOnLift(row, event)) {
    return null
  }
  const timer = window.setTimeout(() => {
    const drag = current()
    if (!drag || drag.liftTimer !== timer || drag.active) {
      return
    }
    drag.liftTimer = null
    drag.lift = foldWorktreeCardForLift({
      row: drag.sourceRow,
      worktreeId: drag.worktreeId,
      executionHostId: drag.executionHostId,
      fast: false
    })
  }, WORKTREE_LIFT_HOLD_MS)
  return timer
}

/** At drag start: fold now if the hold had not yet, quickly, or finish a fold already under way. */
export function foldOnWorktreeDragStart(drag: LiftHold): void {
  if (drag.liftTimer != null) {
    window.clearTimeout(drag.liftTimer)
    drag.liftTimer = null
    drag.lift = foldWorktreeCardForLift({
      row: drag.sourceRow,
      worktreeId: drag.worktreeId,
      executionHostId: drag.executionHostId,
      fast: true
    })
  } else {
    drag.lift?.hurry()
  }
}
