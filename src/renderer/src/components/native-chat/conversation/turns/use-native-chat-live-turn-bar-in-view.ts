import { useLayoutEffect, useState, type RefObject } from 'react'
import type { NativeChatLiveLine } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import { describeNativeChatActiveTurnLabel } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'

const LIVE_TURN_BAR_SELECTOR = '[data-native-chat-turn-status="active"]'

/** Whether the live line's plain Working repeats the running turn's own bar. That bar scrolls away
 *  with its message, so only one the reader can see counts. */
export function useNativeChatLiveLineRepeatsTurnBar(
  liveLine: NativeChatLiveLine | null,
  scrollRef: RefObject<HTMLElement | null>,
  isVisible: boolean,
  /** What the windowed rows are drawn from: the bar mounts, unmounts or is replaced only with these. */
  [slots, virtualItems, rowContext]: readonly [unknown, unknown, unknown]
): boolean {
  const mayRepeat = liveLine !== null
  const [bar, setBar] = useState<Element | null>(null)
  const [inView, setInView] = useState(false)
  useLayoutEffect(() => {
    setBar(mayRepeat ? (scrollRef.current?.querySelector(LIVE_TURN_BAR_SELECTOR) ?? null) : null)
  }, [mayRepeat, scrollRef, slots, virtualItems, rowContext])
  useLayoutEffect(() => {
    const root = scrollRef.current
    // A hidden pane has no geometry; it keeps the last answer until shown.
    if (!bar || !root || !isVisible) {
      return
    }
    // The observer first reports a frame late, which would flash a second Working.
    const edge = root.getBoundingClientRect()
    const box = bar.getBoundingClientRect()
    setInView(box.bottom >= edge.top && box.top <= edge.bottom)
    const observer = new IntersectionObserver(
      (entries) => setInView(entries.at(-1)?.isIntersecting === true),
      { root, threshold: 0.5 }
    )
    observer.observe(bar)
    return () => observer.disconnect()
  }, [bar, isVisible, scrollRef])
  const label = liveLine ? describeNativeChatActiveTurnLabel(liveLine) : null
  return bar !== null && inView && label?.source === 'status' && label.key === 'working'
}
