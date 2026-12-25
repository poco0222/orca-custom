import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import { useWindowStreamVisible } from '@/lib/window-activity/use-window-stream-visibility'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { NativeChatLiveLine } from '../../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import { describeNativeChatActiveTurnLabel } from '../../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { useNativeChatPaneVisible } from '../../../pane/ownership/native-chat-pane-lifetime'
import {
  NativeChatCompanionGuide,
  type NativeChatCompanionPresence
} from './native-chat-companion-guide'
import { NativeChatActivityOrb } from './orb/NativeChatActivityOrb'
import { nativeChatActivityLook, type NativeChatLiveStep } from './orb/native-chat-activity-look'
import './native-chat-companion.css'

/** Whether the orb stands at the live line, and whether a running tool's row may take it. */
function companionWish(line: NativeChatLiveLine | null): {
  active: boolean
  followsTools: boolean
} {
  if (!line) {
    return { active: false, followsTools: false }
  }
  const label = describeNativeChatActiveTurnLabel(line)
  switch (label.source) {
    // Drawn as the compaction row, which has its own orb.
    case 'compacting':
      return { active: false, followsTools: false }
    case 'activity':
      return { active: true, followsTools: true }
    case 'status':
      return { active: true, followsTools: label.key === 'working' }
    case 'waiting':
    case 'retry':
      return { active: true, followsTools: false }
  }
}

/** The transcript's one orb. It lives as long as the transcript, so nothing that redraws
 *  its rows or last line restarts it. */
export function NativeChatCompanion({
  line,
  step,
  tailSlotRef,
  rowsKey,
  onPlace
}: {
  line: NativeChatLiveLine | null
  /** What the live turn's rows show it doing. */
  step: NativeChatLiveStep | null
  tailSlotRef: RefObject<HTMLSpanElement | null>
  /** Changes with what may move the orb's place without a mark of its own: the last row and the last line's box. */
  rowsKey: string
  onPlace: (place: 'tail' | 'tool') => void
}): React.JSX.Element {
  const originRef = useRef<HTMLSpanElement>(null)
  const nodeRef = useRef<HTMLSpanElement>(null)
  const guideRef = useRef<NativeChatCompanionGuide | null>(null)
  const paneVisible = useNativeChatPaneVisible()
  // Pausing costs nothing, so there is no grace to wait out.
  const windowVisible = useWindowStreamVisible(0)
  const reducesEffects = useAppStoreKey(
    'settings',
    (settings) => settings?.reduceVisualEffects === true
  )
  const still = usePrefersReducedMotion() || reducesEffects
  const awake = paneVisible && windowVisible
  const { active, followsTools } = companionWish(line)
  const [presence, setPresence] = useState<NativeChatCompanionPresence>('gone')

  useLayoutEffect(() => {
    const node = nodeRef.current
    const origin = originRef.current
    const column = origin?.closest<HTMLElement>('[data-native-chat-transcript-column]')
    const scroller = origin?.closest<HTMLElement>('[data-native-chat-scroll]')
    if (!node || !origin || !column || !scroller) {
      return
    }
    const guide = new NativeChatCompanionGuide(node, origin, column, scroller, onPlace, setPresence)
    guideRef.current = guide
    return () => {
      guide.dispose()
      guideRef.current = null
      node.hidden = true
      setPresence('gone')
    }
  }, [onPlace])
  useLayoutEffect(() => {
    guideRef.current?.setStill(still)
  }, [onPlace, still])
  useLayoutEffect(() => {
    guideRef.current?.setAwake(awake)
  }, [awake, onPlace])
  // Every commit: the last line may have drawn its slot anew.
  const wishKey = `${active}:${followsTools}:${rowsKey}`
  const sent = useRef<{ key: string; slot: HTMLElement | null; to: object } | null>(null)
  useLayoutEffect(() => {
    const guide = guideRef.current
    const slot = tailSlotRef.current
    const last = sent.current
    if (!guide || (last?.key === wishKey && last.slot === slot && last.to === guide)) {
      return
    }
    sent.current = { key: wishKey, slot, to: guide }
    guide.setWish({ active, followsTools, tailSlot: slot })
  })

  return (
    <span ref={originRef} aria-hidden data-flow-companion="">
      <span ref={nodeRef} hidden data-flow-companion-orb="">
        {presence === 'gone' ? null : (
          <NativeChatActivityOrb
            look={nativeChatActivityLook(line, step)}
            still={still}
            held={presence === 'held'}
          />
        )}
      </span>
    </span>
  )
}
