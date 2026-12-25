import { useLayoutEffect, useRef, type RefObject } from 'react'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import { useWindowStreamVisible } from '@/lib/window-activity/use-window-stream-visibility'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { NativeChatLiveLine } from '../../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import { describeNativeChatActiveTurnLabel } from '../../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { useNativeChatPaneVisible } from '../../../pane/ownership/native-chat-pane-lifetime'
import { NativeChatCompanionGuide } from './native-chat-companion-guide'
import type { NativeChatCompanionMotion } from './native-chat-companion-path'
import './native-chat-companion.css'

/** What the live line's own state asks of the dots. Between steps the agent is waited on again, so
 *  plain working keeps them calm beside the text being read; a running tool's row stirs them. */
function companionWish(line: NativeChatLiveLine | null): {
  motion: NativeChatCompanionMotion | null
  followsTools: boolean
} {
  if (!line) {
    return { motion: null, followsTools: false }
  }
  const label = describeNativeChatActiveTurnLabel(line)
  switch (label.source) {
    // Drawn as the compaction row, which has its own look.
    case 'compacting':
      return { motion: null, followsTools: false }
    case 'activity':
      return { motion: 'work', followsTools: true }
    case 'status':
      return {
        motion: label.key === 'thinking' ? 'work' : 'wait',
        followsTools: label.key === 'working'
      }
    case 'waiting':
    case 'retry':
      return { motion: 'wait', followsTools: false }
  }
}

/** The transcript's one pair of dots. It lives as long as the transcript, so nothing that redraws
 *  its rows or last line restarts it. */
export function NativeChatCompanion({
  line,
  tailSlotRef,
  rowsKey,
  onPlace
}: {
  line: NativeChatLiveLine | null
  tailSlotRef: RefObject<HTMLSpanElement | null>
  /** Changes with what may move the dots' place without a mark of its own: the last row and the last line's box. */
  rowsKey: string
  onPlace: (place: 'tail' | 'tool') => void
}): React.JSX.Element {
  const originRef = useRef<HTMLSpanElement>(null)
  const nodeRef = useRef<HTMLSpanElement>(null)
  const guideRef = useRef<NativeChatCompanionGuide | null>(null)
  const paneVisible = useNativeChatPaneVisible()
  // Pausing costs nothing and they go on from the same pose, so there is no grace to wait out.
  const windowVisible = useWindowStreamVisible(0)
  const reducesEffects = useAppStoreKey(
    'settings',
    (settings) => settings?.reduceVisualEffects === true
  )
  const still = usePrefersReducedMotion() || reducesEffects
  const awake = paneVisible && windowVisible
  const { motion, followsTools } = companionWish(line)

  useLayoutEffect(() => {
    const node = nodeRef.current
    const origin = originRef.current
    const column = origin?.closest<HTMLElement>('[data-native-chat-transcript-column]')
    const scroller = origin?.closest<HTMLElement>('[data-native-chat-scroll]')
    if (!node || !origin || !column || !scroller) {
      return
    }
    const guide = new NativeChatCompanionGuide(node, origin, column, scroller, onPlace)
    guideRef.current = guide
    return () => {
      guide.dispose()
      guideRef.current = null
      node.hidden = true
    }
  }, [onPlace])
  useLayoutEffect(() => {
    guideRef.current?.setStill(still)
  }, [onPlace, still])
  useLayoutEffect(() => {
    guideRef.current?.setAwake(awake)
  }, [awake, onPlace])
  // Every commit: the last line may have drawn its slot anew.
  const wishKey = `${motion}:${followsTools}:${rowsKey}`
  const sent = useRef<{ key: string; slot: HTMLElement | null; to: object } | null>(null)
  useLayoutEffect(() => {
    const guide = guideRef.current
    const slot = tailSlotRef.current
    const last = sent.current
    if (!guide || (last?.key === wishKey && last.slot === slot && last.to === guide)) {
      return
    }
    sent.current = { key: wishKey, slot, to: guide }
    guide.setWish({ motion, followsTools, tailSlot: slot })
  })

  return (
    <span ref={originRef} aria-hidden data-flow-companion="">
      <span
        ref={nodeRef}
        hidden
        data-flow-companion-pair=""
        className="text-chat-foreground-faint"
      />
    </span>
  )
}
