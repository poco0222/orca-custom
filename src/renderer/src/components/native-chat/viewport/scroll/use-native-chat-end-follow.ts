// The one writer of end-following growth: a spring while a turn flows, an instant pin otherwise.

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import { distanceFromBottom, geometryOf } from './native-chat-autoscroll'
import {
  stepNativeChatFollowSpring,
  type NativeChatFollowSpring
} from './native-chat-follow-spring'

/** A transcript just shown is still measuring its rows; pin through that instead of gliding. */
const SETTLE_AFTER_SHOWN_MS = 500
/** A gap between frames this long (a stalled or hidden window) is caught up at once. */
const STALLED_SECONDS = 0.4
/** Farther than this many viewports, start near the end rather than scroll everything past. */
const GLIDE_VIEWPORTS = 0.9
/** Someone else moved the view (rows measured above, a resize): go on from where it is. */
const MOVED_BY_OTHERS_PX = 2

export type NativeChatEndFollow = {
  /** Bring the view to its growing end. `ask`: the reader asked to go there, live turn or not. */
  follow: (ask?: 'ask') => void
  /** A resized viewport keeps its end in place; a glide under way goes on from there. */
  followResize: (endMovedPx: number) => void
  stop: () => void
  /** The transcript was just shown or swapped. */
  noteShown: () => void
  /** The reader's own message starts a turn. */
  noteSent: () => void
}

export function useNativeChatEndFollow({
  scrollRef,
  isWorking,
  canFollow,
  pinEnd,
  writeOffset
}: {
  scrollRef: RefObject<HTMLDivElement | null>
  isWorking: boolean
  /** Following, visible and measurable, with no gesture or hold owning the view right now. */
  canFollow: () => boolean
  pinEnd: () => void
  /** Absent where nothing glides: every follow pins. */
  writeOffset: ((offset: number) => void) | undefined
}): NativeChatEndFollow {
  const reduceMotion = usePrefersReducedMotion()
  const reduceMotionRef = useRef(reduceMotion)
  const isWorkingRef = useRef(isWorking)
  const flowsRef = useRef(false)
  const shownAtRef = useRef(Number.NEGATIVE_INFINITY)
  const frameRef = useRef<number | null>(null)
  const steppedAtRef = useRef<number | null>(null)
  const springRef = useRef<NativeChatFollowSpring>({ at: 0, velocity: 0 })
  useLayoutEffect(() => {
    reduceMotionRef.current = reduceMotion
    isWorkingRef.current = isWorking
    // Stays set once the turn ends: its last words and closing rows still arrive.
    if (isWorking) {
      flowsRef.current = true
    }
  }, [isWorking, reduceMotion])

  const stop = useCallback(() => {
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current)
      frameRef.current = null
    }
    steppedAtRef.current = null
  }, [])
  useEffect(() => stop, [stop])

  const glide = useCallback(() => {
    const step = (now: number): void => {
      frameRef.current = null
      const element = scrollRef.current
      if (!element || !writeOffset || !canFollow()) {
        steppedAtRef.current = null
        return
      }
      const seconds = steppedAtRef.current === null ? 1 / 60 : (now - steppedAtRef.current) / 1000
      if (seconds > STALLED_SECONDS || reduceMotionRef.current) {
        steppedAtRef.current = null
        pinEnd()
        return
      }
      steppedAtRef.current = now
      const { scrollTop, scrollHeight, clientHeight } = element
      const goal = Math.max(0, scrollHeight - clientHeight)
      const spring = springRef.current
      if (Math.abs(scrollTop - spring.at) > MOVED_BY_OTHERS_PX) {
        spring.at = scrollTop
      }
      springRef.current = stepNativeChatFollowSpring(spring, goal, Math.max(0, seconds))
      writeOffset(springRef.current.at)
      if (springRef.current.at === goal) {
        steppedAtRef.current = null
        return
      }
      frameRef.current = window.requestAnimationFrame(step)
    }
    frameRef.current = window.requestAnimationFrame(step)
  }, [canFollow, pinEnd, scrollRef, writeOffset])

  const follow = useCallback(
    (ask?: 'ask') => {
      const element = scrollRef.current
      if (!element || frameRef.current !== null || !canFollow()) {
        return
      }
      const distance = distanceFromBottom(geometryOf(element))
      if (
        !writeOffset ||
        distance <= 1 ||
        reduceMotionRef.current ||
        document.visibilityState !== 'visible' ||
        (!flowsRef.current && ask === undefined) ||
        performance.now() - shownAtRef.current < SETTLE_AFTER_SHOWN_MS
      ) {
        pinEnd()
        return
      }
      const farthest = element.clientHeight * GLIDE_VIEWPORTS
      if (distance > farthest) {
        writeOffset(element.scrollTop + distance - farthest)
      }
      springRef.current = { at: element.scrollTop, velocity: 0 }
      glide()
    },
    [canFollow, glide, pinEnd, scrollRef, writeOffset]
  )

  const followResize = useCallback(
    (endMovedPx: number) => {
      const element = scrollRef.current
      if (frameRef.current === null || !element || !writeOffset) {
        if (canFollow()) {
          pinEnd()
        }
        return
      }
      writeOffset(element.scrollTop + endMovedPx)
    },
    [canFollow, pinEnd, scrollRef, writeOffset]
  )

  const noteShown = useCallback(() => {
    stop()
    flowsRef.current = isWorkingRef.current
    shownAtRef.current = performance.now()
  }, [stop])
  const noteSent = useCallback(() => {
    flowsRef.current = true
    shownAtRef.current = Number.NEGATIVE_INFINITY
  }, [])

  return { follow, followResize, stop, noteShown, noteSent }
}
