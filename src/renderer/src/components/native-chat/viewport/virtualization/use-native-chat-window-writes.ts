import { useCallback, type RefObject } from 'react'
import type { Virtualizer } from '@tanstack/react-virtual'
import type { ProgrammaticScrollMarks } from '@/lib/list-interaction/virtualized-scrolling/programmatic-scroll-marks'
import { geometryOf, type ScrollGeometry } from '../scroll/native-chat-autoscroll'

/** Rows measured later this frame compensate from where the view landed, not the last scroll event. */
function syncVirtualizerOffset(
  virtualizer: Virtualizer<HTMLDivElement, Element>,
  landing: number
): void {
  if (virtualizer.scrollOffset !== null) {
    virtualizer.scrollOffset = landing
  }
}

/** The application's own scroll writes, each marked so its echo never reads as the reader's. */
export function useNativeChatWindowWrites({
  scrollRef,
  virtualizer,
  rowCount,
  isVisible,
  programmaticScrollMarks,
  pendingApplicationGeometryRef,
  finishReaderTakeover,
  endAlign
}: {
  scrollRef: RefObject<HTMLDivElement | null>
  virtualizer: Virtualizer<HTMLDivElement, Element>
  rowCount: number
  isVisible: boolean
  programmaticScrollMarks: ProgrammaticScrollMarks
  pendingApplicationGeometryRef: RefObject<ScrollGeometry | null>
  finishReaderTakeover: () => void
  endAlign: () => void
}): {
  scrollToEnd: () => void
  writeFollowOffset: (offset: number) => void
  restoreScrollOffset: (offset: number) => void
} {
  const scrollToEnd = useCallback(() => {
    const container = scrollRef.current
    if (!isVisible || !container) {
      return
    }
    finishReaderTakeover()
    endAlign()
    // Without windowed rows the virtualizer sees zero height, but unwindowed failure rows may still fill the container.
    if (virtualizer.scrollElement && rowCount > 0) {
      virtualizer.scrollToEnd({ behavior: 'auto' })
      return
    }
    // Use document bottom until layout/windowed rows give the virtualizer a real end target.
    const previous = container.scrollTop
    container.scrollTop = container.scrollHeight
    if (container.scrollTop !== previous) {
      programmaticScrollMarks.mark(container.scrollTop)
    }
  }, [
    endAlign,
    finishReaderTakeover,
    isVisible,
    programmaticScrollMarks,
    scrollRef,
    rowCount,
    virtualizer
  ])

  const writeFollowOffset = useCallback(
    (offset: number) => {
      const container = scrollRef.current
      if (!isVisible || !container) {
        return
      }
      finishReaderTakeover()
      endAlign()
      // An older command would keep pulling the view to where it aimed.
      virtualizer.cancelScroll()
      const previous = container.scrollTop
      container.scrollTop = offset
      const landing = container.scrollTop
      if (landing === previous) {
        return
      }
      programmaticScrollMarks.mark(landing)
      pendingApplicationGeometryRef.current = geometryOf(container)
      syncVirtualizerOffset(virtualizer, landing)
    },
    [
      endAlign,
      finishReaderTakeover,
      isVisible,
      pendingApplicationGeometryRef,
      programmaticScrollMarks,
      scrollRef,
      virtualizer
    ]
  )

  const restoreScrollOffset = useCallback(
    (offset: number) => {
      const container = scrollRef.current
      if (!isVisible || !container) {
        return
      }
      finishReaderTakeover()
      endAlign()
      if (virtualizer.scrollElement) {
        virtualizer.scrollToOffset(offset, { behavior: 'auto' })
        return
      }
      const previous = container.scrollTop
      container.scrollTop = offset
      if (container.scrollTop !== previous) {
        programmaticScrollMarks.mark(container.scrollTop)
      }
    },
    [endAlign, finishReaderTakeover, isVisible, programmaticScrollMarks, scrollRef, virtualizer]
  )

  return { scrollToEnd, writeFollowOffset, restoreScrollOffset }
}
