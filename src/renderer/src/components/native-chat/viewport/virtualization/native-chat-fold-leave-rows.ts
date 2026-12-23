import type { Virtualizer } from '@tanstack/react-virtual'
import type { NativeChatTranscriptSlot } from '../../conversation/slots/native-chat-transcript-slots'

/** On a row closing as its settled turn folds, holding the px of its own gap to the row above. The
 *  box before it may also stand for thousands of px of rows that aren't mounted. */
export const NATIVE_CHAT_FOLD_LEAVE_ATTRIBUTE = 'data-native-chat-fold-leave'

export function nativeChatFoldLeaveGap(row: HTMLElement): number {
  return Number(row.getAttribute(NATIVE_CHAT_FOLD_LEAVE_ATTRIBUTE))
}

export function nativeChatSlotFolds(slot: NativeChatTranscriptSlot | undefined): boolean {
  return slot?.kind === 'message' && slot.leaving === 'fold'
}

/** Where the folding turn's rows with nothing of it kept after them start: those close under its
 *  text and move none of it. The slots' length when a kept row ends the turn. */
export function nativeChatFoldsUnderTextFrom(slots: readonly NativeChatTranscriptSlot[]): number {
  let from = slots.findLastIndex(nativeChatSlotFolds)
  if (from === -1 || slots[from + 1]?.turnKey === slots[from]!.turnKey) {
    return slots.length
  }
  while (nativeChatSlotFolds(slots[from - 1])) {
    from--
  }
  return from
}

/** While a fold closes above the reader's place, whether the scroll takes up this size change: one
 *  of its rows, or the turn bar above taking back the pull it had on the first of them. Undefined
 *  for any other change. */
export function nativeChatFoldHoldAdjusts(
  holdsBelow: { readonly current: boolean } | undefined,
  slots: readonly NativeChatTranscriptSlot[],
  index: number,
  delta: number,
  {
    scrollDirection,
    scrollOffset
  }: Pick<Virtualizer<HTMLDivElement, Element>, 'scrollDirection' | 'scrollOffset'>
): boolean | undefined {
  if (!holdsBelow?.current) {
    return undefined
  }
  const underFrom = nativeChatFoldsUnderTextFrom(slots)
  const closesAbove = (at: number): boolean => at < underFrom && nativeChatSlotFolds(slots[at])
  if (!closesAbove(index) && !closesAbove(index + 1)) {
    return undefined
  }
  const offset = scrollOffset ?? 0
  // Past the top nothing is left to give, and an unapplied write would linger.
  return scrollDirection !== 'backward' && offset > 0 && offset + delta >= 0
}

/** A closing row's margin eats the gap above it, which its box can't show. */
export function nativeChatFoldLeaveMargin(element: Element): number {
  return element.hasAttribute(NATIVE_CHAT_FOLD_LEAVE_ATTRIBUTE)
    ? Number.parseFloat(getComputedStyle(element).marginTop) || 0
    : 0
}

/** Whether a reader away from the end reads below the fold: their selection is there, or most of
 *  the view is. */
export function nativeChatFoldHoldsBelow(
  root: HTMLElement,
  foldTop: number,
  foldBottom: number,
  selection: Selection | null
): boolean {
  if (selection && !selection.isCollapsed && root.contains(selection.anchorNode)) {
    return selection.getRangeAt(0).getBoundingClientRect().top >= foldBottom
  }
  const view = root.getBoundingClientRect()
  return (foldTop + foldBottom) / 2 < (view.top + view.bottom) / 2
}
