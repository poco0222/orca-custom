import { useNativeChatViewDisconnect } from '../../pane/ownership/use-native-chat-view-disconnect'
import { useNativeChatReaderReturn } from './use-native-chat-reader-return'
import { useNativeChatTranscriptResize } from './use-native-chat-transcript-resize'
import { useNativeChatJumpVisibility } from './use-native-chat-jump-visibility'
import { useNativeChatFollowControl } from './use-native-chat-follow-control'

import { useCallback, useLayoutEffect, useRef } from 'react'
import type { UIEventHandler } from 'react'
import {
  distanceFromBottom,
  geometryOf,
  hasMeasurableViewport,
  isNearBottom,
  NATIVE_CHAT_FOLLOW_REARM_PX,
  nextFollowingEnd,
  type ScrollGeometry
} from './native-chat-autoscroll'
import type {
  NativeChatTranscriptScroll,
  NativeChatTranscriptScrollOptions
} from './native-chat-transcript-scroll-types'
import type { NativeChatAlignEdge } from '../virtualization/use-native-chat-viewport-align'

export function useNativeChatTranscriptScroll({
  scrollRef,
  contentRef,
  itemCount,
  isWorking,
  showsTailRow,
  isVisible,
  alignToViewportTop,
  isAlignPending,
  scrollToEnd,
  writeFollowOffset,
  restoreScrollOffset,
  consumeProgrammaticScroll,
  takePendingApplicationGeometry,
  reconcileReaderScroll,
  onLeaveEnd,
  onReturnToEnd,
  transcriptKey
}: NativeChatTranscriptScrollOptions): NativeChatTranscriptScroll {
  const followingRef = useRef(true)
  const previousGeometryRef = useRef<ScrollGeometry | null>(null)
  const readerReturn = useNativeChatReaderReturn(
    scrollRef,
    followingRef,
    previousGeometryRef,
    takePendingApplicationGeometry
  )
  const { performApplicationScroll, observeVisibility, readerAtEnd } = readerReturn
  const isVisibleRef = useRef(isVisible)
  const previousIsVisibleRef = useRef(isVisible)
  const previousDistanceFromEndRef = useRef(Number.POSITIVE_INFINITY)

  const { showJump, setShowJump, detachedScrollTopRef, syncScrollState } =
    useNativeChatJumpVisibility({ scrollRef, isVisibleRef, followingRef, transcriptKey })

  const leaveEnd = useCallback(() => {
    followingRef.current = false
    onLeaveEnd?.()
    const element = scrollRef.current
    if (element) {
      previousDistanceFromEndRef.current = distanceFromBottom(geometryOf(element))
    }
    // Replace a pending virtualizer target before the browser applies the gesture.
    reconcileReaderScroll(true)
    syncScrollState()
  }, [onLeaveEnd, reconcileReaderScroll, scrollRef, syncScrollState])

  const returnAfterSelection = useCallback(() => {
    followingRef.current = true
    syncScrollState()
    onReturnToEnd?.()
  }, [onReturnToEnd, syncScrollState])
  const {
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
  } = useNativeChatFollowControl({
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
  })

  const onScroll = useCallback<UIEventHandler<HTMLDivElement>>(
    (event) => {
      const element = scrollRef.current
      if (!isVisibleRef.current || !hasMeasurableViewport(element)) {
        return
      }
      const geometry = geometryOf(element)
      const pendingApplicationGeometry = takePendingApplicationGeometry?.() ?? null
      if (pendingApplicationGeometry) {
        previousGeometryRef.current = pendingApplicationGeometry
      }
      const previous = previousGeometryRef.current
      const programmatic = consumeProgrammaticScroll(event.nativeEvent, previous)
      const pressed = pressedTop()
      if (
        followingRef.current &&
        !programmatic &&
        pressed !== null &&
        geometry.scrollTop < pressed - NATIVE_CHAT_FOLLOW_REARM_PX
      ) {
        // Dragged up while the reply grows: the extent changes, so the movement alone can't tell.
        previousGeometryRef.current = geometry
        readerLeavesEnd()
        return
      }
      observeForwardedMovement(geometry, programmatic)
      const wasFollowing = followingRef.current
      const settling = isAlignPending()
      followingRef.current = nextFollowingEnd({
        following: wasFollowing,
        programmatic,
        geometry,
        previous,
        previousDistanceFromEnd: previousDistanceFromEndRef.current,
        settling
      })
      if (wasFollowing && !followingRef.current) {
        clearForwardedScroll()
        stopFollow()
        releaseHolds()
        onLeaveEnd?.()
      }
      reconcileReaderScroll(false)
      previousDistanceFromEndRef.current = distanceFromBottom(geometry)
      syncScrollState(geometry)
      if (readerReturn.readerReturned(geometry, programmatic)) {
        onReturnToEnd?.()
      }
      if (
        followingRef.current &&
        previous !== null &&
        !programmatic &&
        !settling &&
        !isNearBottom(geometry, NATIVE_CHAT_FOLLOW_REARM_PX)
      ) {
        followEnd()
      }
    },
    [
      clearForwardedScroll,
      consumeProgrammaticScroll,
      isAlignPending,
      observeForwardedMovement,
      onLeaveEnd,
      onReturnToEnd,
      pressedTop,
      readerLeavesEnd,
      readerReturn,
      reconcileReaderScroll,
      releaseHolds,
      scrollRef,
      followEnd,
      stopFollow,
      syncScrollState,
      takePendingApplicationGeometry
    ]
  )

  const scrollToBottom = useCallback(
    (reason?: 'send') => {
      if (!isVisibleRef.current) {
        return
      }
      clearForwardedScroll()
      releaseHolds()
      followingRef.current = true
      if (reason === 'send') {
        noteSent()
      }
      followEnd('ask')
      setShowJump(false)
      onReturnToEnd?.(reason)
    },
    [clearForwardedScroll, followEnd, noteSent, onReturnToEnd, releaseHolds, setShowJump]
  )

  const scrollMessageToTop = useCallback(
    (element: HTMLElement, edge?: NativeChatAlignEdge, inset?: number) => {
      clearForwardedScroll()
      stopFollow()
      releaseHolds()
      followingRef.current = false
      onLeaveEnd?.()
      alignToViewportTop(element, edge, inset)
    },
    [alignToViewportTop, clearForwardedScroll, onLeaveEnd, releaseHolds, stopFollow]
  )

  useNativeChatViewDisconnect(() => {
    previousIsVisibleRef.current = isVisibleRef.current = false
    stopFollow()
    observeVisibility(false, false)
    takePendingApplicationGeometry?.()
  })

  const committedTranscriptKeyRef = useRef(transcriptKey)
  const committedItemCountRef = useRef(0)
  useLayoutEffect(() => {
    const swapped = committedTranscriptKeyRef.current !== transcriptKey
    committedTranscriptKeyRef.current = transcriptKey
    if (swapped) {
      followingRef.current = true
      detachedScrollTopRef.current = null
      previousGeometryRef.current = null
      previousDistanceFromEndRef.current = Number.POSITIVE_INFINITY
      takePendingApplicationGeometry?.()
    }
    if (isVisible !== previousIsVisibleRef.current || swapped) {
      clearForwardedScroll()
      if (!isVisible) {
        takePendingApplicationGeometry?.()
      }
    }
    const revealed = (isVisible && !previousIsVisibleRef.current) || (isVisible && swapped)
    isVisibleRef.current = isVisible
    previousIsVisibleRef.current = isVisible
    observeVisibility(isVisible, revealed)
    const firstRows = committedItemCountRef.current === 0 && itemCount > 0
    committedItemCountRef.current = itemCount
    if (!isVisible) {
      stopFollow()
      return
    }
    if (revealed || firstRows) {
      noteShown()
    }
    if (!followingRef.current) {
      if (revealed) {
        if (detachedScrollTopRef.current !== null) {
          const offset = detachedScrollTopRef.current
          performApplicationScroll(() => restoreScrollOffset(offset))
        }
        followingRef.current = readerAtEnd(NATIVE_CHAT_FOLLOW_REARM_PX)
      }
      syncScrollState()
      return
    }
    followEnd()
  }, [
    clearForwardedScroll,
    detachedScrollTopRef,
    followEnd,
    noteShown,
    stopFollow,
    isVisible,
    itemCount,
    isWorking,
    performApplicationScroll,
    readerAtEnd,
    observeVisibility,
    restoreScrollOffset,
    showsTailRow,
    syncScrollState,
    takePendingApplicationGeometry,
    transcriptKey
  ])

  useNativeChatTranscriptResize({
    scrollRef,
    contentRef,
    isVisibleRef,
    observeResize: readerReturn.observeResize,
    followingRef,
    followEnd,
    followResize,
    syncScrollState
  })

  const { isFollowingEnd: followsEnd } = readerReturn
  const isFollowingEnd = useCallback(
    () => followsEnd() && !isDisclosing(),
    [followsEnd, isDisclosing]
  )

  return {
    showJump,
    recordReaderScroll: readerReturn.recordReaderScroll,
    onScroll,
    scrollToBottom,
    readerAtEnd: readerReturn.readerAtEnd,
    scrollMessageToTop,
    readerLeavesEnd,
    isFollowingEnd,
    followsEnd,
    forwardedGesture
  }
}
