import { useLayoutEffect, useRef, type RefObject } from 'react'
import {
  NATIVE_CHAT_FOLD_LEAVE_ATTRIBUTE,
  nativeChatFoldLeaveGap
} from '../../viewport/virtualization/native-chat-fold-leave-rows'
import {
  animateNativeChatClosing,
  NATIVE_CHAT_CLOSE_MS,
  nativeChatClosingEndsScrolling
} from './native-chat-closing-steps'
import type { NativeChatTurnFolding } from './use-native-chat-folding-turn'

function foldEndsScrolling(space: HTMLElement, height: number): boolean {
  const view = space.closest<HTMLElement>('[data-native-chat-scroll]')
  const rows = view?.querySelectorAll<HTMLElement>(`[${NATIVE_CHAT_FOLD_LEAVE_ATTRIBUTE}]`) ?? []
  const closing = [...rows].reduce(
    (sum, row) => sum + row.offsetHeight + nativeChatFoldLeaveGap(row),
    0
  )
  return view !== null && nativeChatClosingEndsScrolling(view, closing, height)
}

/** A thought still open under the live line leaves with its turn. Its space closes after it, empty,
 *  so the text above isn't dropped by its height in one frame. */
export function useNativeChatOpenThoughtLeave(
  live: boolean,
  { motionKey, turnKey }: Pick<NativeChatTurnFolding, 'motionKey' | 'turnKey'>
): { lineRef: RefObject<HTMLDivElement | null>; spaceRef: RefObject<HTMLDivElement | null> } {
  const lineRef = useRef<HTMLDivElement | null>(null)
  const spaceRef = useRef<HTMLDivElement | null>(null)
  const openHeight = useRef(0)
  const closingRef = useRef<Animation | null>(null)
  const folding = turnKey !== undefined
  // A list shows one chat after another: none takes the last one's thought or its closing space.
  useLayoutEffect(
    () => () => {
      closingRef.current?.cancel()
      closingRef.current = null
      openHeight.current = 0
    },
    [motionKey]
  )
  useLayoutEffect(() => {
    const line = lineRef.current
    if (live) {
      // The next turn's line takes the place at once.
      closingRef.current?.cancel()
      closingRef.current = null
    }
    if (live && line) {
      // The height last drawn: at the turn's end the thought is already gone.
      const observer = new ResizeObserver(() => {
        const label = line.querySelector<HTMLElement>('[data-native-chat-turn-activity]')
        openHeight.current = label ? Math.round(line.offsetHeight - label.offsetHeight) : 0
      })
      observer.observe(line)
      return () => observer.disconnect()
    }
    const height = openHeight.current
    openHeight.current = 0
    const space = spaceRef.current
    if (folding && height > 0 && space) {
      const closing = animateNativeChatClosing(
        space,
        height,
        (left) => ({ height: `${Math.round(height * left)}px` }),
        { fill: 'backwards' }
      )
      closingRef.current = closing
      // Measured with the space held open: a layout without it would clamp a reader's scroll.
      if (foldEndsScrolling(space, height)) {
        closing.effect?.updateTiming({ delay: NATIVE_CHAT_CLOSE_MS })
      }
    }
    return undefined
  }, [live, folding, motionKey])
  return { lineRef, spaceRef }
}
