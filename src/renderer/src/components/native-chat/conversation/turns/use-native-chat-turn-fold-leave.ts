import { useLayoutEffect, useMemo, type RefObject } from 'react'
import type { NativeChatTranscriptSlot } from '../slots/native-chat-transcript-slots'
import { nativeChatSlotKey } from '../slots/native-chat-transcript-slot-selection'
import {
  animateNativeChatClosing,
  NATIVE_CHAT_CLOSE_MS,
  nativeChatClosingEndsScrolling
} from './native-chat-closing-steps'
import type { NativeChatTurnFolding } from './use-native-chat-folding-turn'
import {
  NATIVE_CHAT_FOLD_LEAVE_ATTRIBUTE,
  nativeChatFoldHoldsBelow,
  nativeChatFoldLeaveGap,
  nativeChatFoldsUnderTextFrom,
  nativeChatSlotFolds
} from '../../viewport/virtualization/native-chat-fold-leave-rows'

/** Open above, where a row may draw into the gap before it. */
const FOLD_CLIP = 'inset(-12px -12px 0 -12px)'

/** The turn bar's element that pulls the work under it closer (`-mb-2`), which lets go as it closes. */
function barPull(firstRow: HTMLElement): { element: HTMLElement; px: number } | null {
  // The row mounted before it may be any earlier one the window keeps.
  const above = firstRow.parentElement?.querySelector(
    `:scope > [data-index="${Number(firstRow.dataset.index) - 1}"]`
  )
  const bar = above?.querySelector<HTMLElement>('[data-native-chat-turn-status]')
  for (const element of [bar, bar?.parentElement]) {
    const px = element ? Number.parseFloat(getComputedStyle(element).marginBottom) : 0
    if (element && px < 0) {
      return { element, px }
    }
  }
  return null
}

/** Closes the rows together with the gaps above them; the last `under` of them close below the text.
 *  Each side steps by its own whole pixels, as the text only moves with one of them. */
function closeRows(
  view: HTMLElement,
  rows: readonly HTMLElement[],
  heights: readonly number[],
  under: number
): Animation[] {
  const gaps = rows.map(nativeChatFoldLeaveGap)
  const pull = barPull(rows[0]!)
  const firstUnder = rows.length - under
  const height = (from: number, to: number): number =>
    [...heights.slice(from, to), ...gaps.slice(from, to)].reduce((sum, px) => sum + px, 0)
  const abovePx = height(0, firstUnder) + (pull?.px ?? 0)
  const underPx = height(firstUnder, rows.length)
  const delay = nativeChatClosingEndsScrolling(view, abovePx, underPx) ? NATIVE_CHAT_CLOSE_MS : 0
  const closings = rows.map((row, index) =>
    animateNativeChatClosing(
      row,
      index < firstUnder ? abovePx : underPx,
      (left) => ({
        height: `${heights[index]! * left}px`,
        marginTop: `${gaps[index]! * (left - 1)}px`,
        opacity: left,
        clipPath: FOLD_CLIP
      }),
      { fill: 'forwards', delay: index < firstUnder ? 0 : delay }
    )
  )
  return pull
    ? [
        animateNativeChatClosing(
          pull.element,
          abovePx,
          (left) => ({ marginBottom: `${pull.px * left}px` }),
          { fill: 'forwards' }
        ),
        ...closings
      ]
    : closings
}

/** Closes the folding turn's rows with the gaps above them. A fold the reader can't see, or one
 *  taller than the view, still goes at once: closing it would only scroll rows past. */
export function useNativeChatTurnFoldLeave(
  scrollRef: RefObject<HTMLDivElement | null>,
  slots: readonly NativeChatTranscriptSlot[],
  { turnKey, nextTurnLive, end, holdsBelowRef }: NativeChatTurnFolding,
  { forgetRowSize }: { forgetRowSize: (key: string) => void },
  { isFollowingEnd }: { isFollowingEnd: () => boolean }
): void {
  // Every folding row, mounted or not; the text holds while the reply's last words draw.
  const rowKeys = useMemo(
    () =>
      turnKey === undefined
        ? ''
        : slots.filter(nativeChatSlotFolds).map(nativeChatSlotKey).join('\n'),
    [turnKey, slots]
  )
  const rowsUnder = useMemo(
    () =>
      turnKey === undefined
        ? 0
        : slots.slice(nativeChatFoldsUnderTextFrom(slots)).filter(nativeChatSlotFolds).length,
    [turnKey, slots]
  )
  // A next turn draws under these rows and holds the end: closing on would drop the text it raised.
  const nextTakesPlace = nextTurnLive && rowsUnder > 0
  useLayoutEffect(() => {
    if (nextTakesPlace && isFollowingEnd()) {
      end()
    }
  }, [end, isFollowingEnd, nextTakesPlace])
  // Before paint, so a fold that isn't animated is never drawn open after its turn settled.
  useLayoutEffect(() => {
    if (turnKey === undefined) {
      return
    }
    const root = scrollRef.current
    const rows = root
      ? [...root.querySelectorAll<HTMLElement>(`[${NATIVE_CHAT_FOLD_LEAVE_ATTRIBUTE}]`)]
      : []
    const view = root?.getBoundingClientRect()
    const boxes = rows.map((row) => row.getBoundingClientRect())
    if (
      !root ||
      !view ||
      document.visibilityState !== 'visible' ||
      rows.length === 0 ||
      rows.length !== rowKeys.split('\n').length ||
      boxes.reduce((sum, box) => sum + box.height, 0) > view.height ||
      // The gap under a row closes with it, so a row just past the top still counts.
      !boxes.some(
        (box, i) =>
          box.bottom + nativeChatFoldLeaveGap(rows[i]!) > view.top && box.top < view.bottom
      )
    ) {
      end()
      return
    }
    // A turn that keeps no text has none for its rows to close under.
    const under = rowsUnder < rows.length ? rowsUnder : 0
    holdsBelowRef.current =
      !isFollowingEnd() &&
      nativeChatFoldHoldsBelow(
        root,
        boxes[0]!.top,
        boxes[rows.length - under - 1]!.bottom,
        document.getSelection()
      )
    const closings = closeRows(
      root,
      rows,
      boxes.map((box) => box.height),
      under
    )
    closings.at(-1)!.onfinish = end
    return () => {
      holdsBelowRef.current = false
      for (const closing of closings) {
        closing.cancel()
      }
      for (const row of rows) {
        // Its closed height is no estimate for when the reader opens the turn.
        if (!row.isConnected && row.dataset.nativeChatRowKey) {
          forgetRowSize(row.dataset.nativeChatRowKey)
        }
      }
    }
  }, [end, forgetRowSize, holdsBelowRef, isFollowingEnd, rowKeys, rowsUnder, scrollRef, turnKey])
}
