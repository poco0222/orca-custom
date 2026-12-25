// Joins what moves a following view (the end follow) with what stops it: gestures, holds, frames.

import { useCallback, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { hasMeasurableViewport, type ScrollGeometry } from './native-chat-autoscroll'
import type { NativeChatTranscriptScrollOptions } from './native-chat-transcript-scroll-types'
import { useNativeChatEndFollow } from './use-native-chat-end-follow'
import { useNativeChatForwardedScroll } from './use-native-chat-forwarded-scroll'
import { useNativeChatReaderHolds } from './use-native-chat-reader-holds'

export function useNativeChatFollowControl({
  scrollRef,
  isVisible,
  isVisibleRef,
  isWorking,
  followingRef,
  previousGeometryRef,
  isAlignPending,
  performApplicationScroll,
  scrollToEnd,
  writeFollowOffset,
  reconcileReaderScroll,
  leaveEnd,
  returnAfterSelection
}: Pick<
  NativeChatTranscriptScrollOptions,
  | 'scrollRef'
  | 'isVisible'
  | 'isWorking'
  | 'isAlignPending'
  | 'scrollToEnd'
  | 'writeFollowOffset'
  | 'reconcileReaderScroll'
> & {
  isVisibleRef: RefObject<boolean>
  followingRef: RefObject<boolean>
  previousGeometryRef: RefObject<ScrollGeometry | null>
  performApplicationScroll: (write: () => void) => void
  leaveEnd: () => void
  returnAfterSelection: () => void
}) {
  // These four call one another; each reads the others when it runs.
  const followEndRef = useRef<(ask?: 'ask') => void>(() => {})
  const resumeFollow = useCallback(() => followEndRef.current(), [])
  const { clearForwardedScroll, observeForwardedMovement, forwardedGesture, deferPinIfForwarding } =
    useNativeChatForwardedScroll({
      scrollRef,
      isVisibleRef,
      followingRef,
      previousGeometryRef,
      isAlignPending,
      resumeFollow,
      reconcileReaderScroll,
      readerLeavesEnd: leaveEnd
    })

  const stopFollowRef = useRef<() => void>(() => {})
  const holdView = useCallback(() => {
    stopFollowRef.current()
    // A pin just made keeps aiming at the end for a few frames, chasing the row that opens.
    if (scrollRef.current) {
      writeFollowOffset?.(scrollRef.current.scrollTop)
    }
  }, [scrollRef, writeFollowOffset])
  const holds = useNativeChatReaderHolds({
    scrollRef,
    isVisible,
    followingRef,
    onHold: holdView,
    onResume: resumeFollow,
    onLeave: () => readerLeavesEnd(),
    onReturn: returnAfterSelection
  })
  const { isHeld, isDisclosing, pressedTop, release: releaseHolds } = holds
  const readerLeavesEnd = useCallback(() => {
    clearForwardedScroll()
    stopFollowRef.current()
    releaseHolds()
    leaveEnd()
  }, [clearForwardedScroll, leaveEnd, releaseHolds])

  const canFollow = useCallback(
    () =>
      followingRef.current &&
      isVisibleRef.current &&
      !isHeld() &&
      hasMeasurableViewport(scrollRef.current) &&
      !deferPinIfForwarding(),
    [deferPinIfForwarding, followingRef, isHeld, isVisibleRef, scrollRef]
  )
  const pinEnd = useCallback(() => {
    clearForwardedScroll()
    performApplicationScroll(scrollToEnd)
  }, [clearForwardedScroll, performApplicationScroll, scrollToEnd])
  const writeOffset = useMemo(
    () =>
      writeFollowOffset &&
      ((offset: number) => performApplicationScroll(() => writeFollowOffset(offset))),
    [performApplicationScroll, writeFollowOffset]
  )
  const {
    follow: followEnd,
    followResize,
    stop: stopFollow,
    noteShown,
    noteSent
  } = useNativeChatEndFollow({ scrollRef, isWorking, canFollow, pinEnd, writeOffset })
  useLayoutEffect(() => {
    followEndRef.current = followEnd
    stopFollowRef.current = stopFollow
  }, [followEnd, stopFollow])

  return {
    clearForwardedScroll,
    observeForwardedMovement,
    forwardedGesture,
    readerLeavesEnd,
    pressedTop,
    isDisclosing,
    releaseHolds,
    followEnd,
    followResize,
    stopFollow,
    noteShown,
    noteSent
  }
}
