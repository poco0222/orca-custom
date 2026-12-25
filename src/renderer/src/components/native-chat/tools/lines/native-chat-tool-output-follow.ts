const AT_END_PX = 8
/** How far the view a reader scrolls can trail the text already drawn. */
const VIEW_LAG_MS = 50

/** Whether growing output keeps its newest line in view, and the position that was last accounted for. */
export type ToolOutputFollow = {
  follows: boolean
  top: number
  end: number
  /** Where the end was before each recent draw. */
  passedEnds: { at: number; end: number }[]
}

export function toolOutputFollow(follows: boolean): ToolOutputFollow {
  return { follows, top: 0, end: 0, passedEnds: [] }
}

function scrollEnd(element: HTMLElement): number {
  return element.scrollHeight - element.clientHeight
}

/** Anywhere but the last accounted position is the reader's doing, or the text shrinking under it. */
export function noteReaderScroll(follow: ToolOutputFollow, element: HTMLElement): void {
  const top = element.scrollTop
  const end = scrollEnd(element)
  if (top < follow.top && (end === follow.end || end - top > 1)) {
    follow.follows = false
  } else if (top > follow.top) {
    // Under steady output the end moves on before the reader's arrival at it is reported.
    const since = performance.now() - VIEW_LAG_MS
    const shownEnd = follow.passedEnds.find(({ at }) => at >= since)?.end ?? end
    if (Math.min(shownEnd, end) - top < AT_END_PX) {
      follow.follows = true
    }
  }
  follow.top = top
  follow.end = end
}

/** Draws through `draw`, then goes to the new end only if the reader is still following. */
export function drawFollowed(
  follow: ToolOutputFollow,
  element: HTMLElement,
  draw: () => void,
  mayFollow: () => boolean
): void {
  // The reader may have moved since the last scroll event; writing first would undo it.
  noteReaderScroll(follow, element)
  const at = performance.now()
  follow.passedEnds = follow.passedEnds.filter((passed) => passed.at >= at - VIEW_LAG_MS)
  follow.passedEnds.push({ at, end: follow.end })
  draw()
  if (!mayFollow()) {
    follow.follows = false
  }
  if (follow.follows) {
    element.scrollTop = element.scrollHeight
  }
  // Accounted for here, not in the scroll event: by then the reader's own move may be mixed in.
  follow.top = element.scrollTop
  follow.end = scrollEnd(element)
}
