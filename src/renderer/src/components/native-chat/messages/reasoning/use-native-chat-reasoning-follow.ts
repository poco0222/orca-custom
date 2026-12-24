import { useLayoutEffect, useRef, useState } from 'react'

const END_SLACK_PX = 4

function selectionReaches(element: HTMLElement): boolean {
  const selection = document.getSelection()
  return (
    selection !== null &&
    !selection.isCollapsed &&
    selection.rangeCount > 0 &&
    selection.getRangeAt(0).intersectsNode(element)
  )
}

/** Keeps streaming reasoning at its end inside its own scroller. Scrolling up or selecting text
 *  pauses it; being back at the end with nothing selected here resumes. */
export function useNativeChatReasoningFollow(
  streaming: boolean
): React.RefObject<HTMLDivElement | null> {
  const scroller = useRef<HTMLDivElement | null>(null)
  // The reveal outlives `streaming`, so a thought once live keeps following until its text settles.
  const [wasLive, setWasLive] = useState(streaming)
  if (streaming && !wasLive) {
    setWasLive(true)
  }

  useLayoutEffect(() => {
    const element = scroller.current
    const content = element?.firstElementChild
    if (!wasLive || !element || !content) {
      return
    }
    let following = true
    let pinnedTop = 0
    let lastTop = 0
    const pin = (): void => {
      // Read here too: text can grow before selectionchange is delivered.
      if (following) {
        following = !selectionReaches(element)
      }
      if (following) {
        element.scrollTop = element.scrollHeight
        pinnedTop = lastTop = element.scrollTop
      }
    }
    const isLive = (): boolean => content.hasAttribute('data-native-chat-streaming')
    const atEnd = (): boolean =>
      element.scrollHeight - element.clientHeight - element.scrollTop <= END_SLACK_PX
    const onScroll = (): void => {
      const top = element.scrollTop
      // Our own pin reports late and must not undo a pause made since.
      if (top === lastTop) {
        return
      }
      const movedDown = top > lastTop
      lastTop = top
      if (atEnd()) {
        if (movedDown && !selectionReaches(element)) {
          following = true
          pinnedTop = top
        }
      } else if (top < pinnedTop - END_SLACK_PX) {
        following = false
      }
    }
    const onSelectionChange = (): void => {
      if (selectionReaches(element)) {
        following = false
      } else if (!following && atEnd()) {
        following = true
        pinnedTop = element.scrollTop
      }
    }
    const growth = new ResizeObserver(() => {
      if (isLive()) {
        pin()
      }
    })
    // The last words land in the commit that ends the stream.
    const end = new MutationObserver(() => {
      if (!isLive()) {
        pin()
      }
    })
    pin()
    growth.observe(content)
    end.observe(content, { attributeFilter: ['data-native-chat-streaming'] })
    element.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('selectionchange', onSelectionChange)
    return () => {
      growth.disconnect()
      end.disconnect()
      element.removeEventListener('scroll', onScroll)
      document.removeEventListener('selectionchange', onSelectionChange)
    }
  }, [wasLive])

  return scroller
}
