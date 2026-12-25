import { useCallback, useRef, useState, type RefObject } from 'react'
import {
  geometryOf,
  hasMeasurableViewport,
  shouldShowJumpToLatest,
  type ScrollGeometry
} from './native-chat-autoscroll'
import { nextKeyedTranscriptState } from '../keyed-transcript-state'

/** Whether Jump to latest shows, and the place a detached reader returns to. */
export function useNativeChatJumpVisibility({
  scrollRef,
  isVisibleRef,
  followingRef,
  transcriptKey
}: {
  scrollRef: RefObject<HTMLDivElement | null>
  isVisibleRef: RefObject<boolean>
  followingRef: RefObject<boolean>
  transcriptKey: string | undefined
}) {
  const [showJumpState, setShowJumpState] = useState({ key: transcriptKey, value: false })
  const showJump = showJumpState.key === transcriptKey ? showJumpState.value : false
  const setShowJump = useCallback(
    (shown: boolean) =>
      setShowJumpState((previous) => nextKeyedTranscriptState(previous, transcriptKey, shown)),
    [transcriptKey]
  )
  const detachedScrollTopRef = useRef<number | null>(null)
  const syncScrollState = useCallback(
    (knownGeometry?: ScrollGeometry): ScrollGeometry | null => {
      if (followingRef.current) {
        detachedScrollTopRef.current = null
        setShowJump(false)
        return knownGeometry ?? null
      }
      const element = scrollRef.current
      if (!isVisibleRef.current || !hasMeasurableViewport(element)) {
        return null
      }
      const geometry = knownGeometry ?? geometryOf(element)
      detachedScrollTopRef.current = geometry.scrollTop
      setShowJump(shouldShowJumpToLatest(false, geometry))
      return geometry
    },
    [followingRef, isVisibleRef, scrollRef, setShowJump]
  )
  return { showJump, setShowJump, detachedScrollTopRef, syncScrollState }
}
