import { useLayoutEffect, useRef, type RefObject } from 'react'
import { logoMotionReduced, logoStep } from '@/components/agent/status/logo-motion'
import {
  observeOffscreenAnimation,
  OFFSCREEN_ANIMATION_ATTRIBUTE
} from '@/lib/window-activity/offscreen-animation-pause'

const SPINNING = 'data-tree-logo-spinning'

/** The stylesheet turns the mark; stopping eases it on to its next upright-looking angle instead of snapping back. */
export function useTreeLogoSpin(
  running: boolean,
  agentType: string | null | undefined
): RefObject<HTMLSpanElement | null> {
  const ref = useRef<HTMLSpanElement | null>(null)
  useLayoutEffect(() => {
    const host = ref.current
    if (!running || !host) {
      return
    }
    host.setAttribute(SPINNING, '')
    const stopObserving = observeOffscreenAnimation(host)
    return () => {
      const mark = host.querySelector('.worktree-agent-cli-icon > *')
      const turn = mark?.getAnimations?.()[0]
      const progress = turn?.effect?.getComputedTiming().progress
      const settle = !host.hasAttribute(OFFSCREEN_ANIMATION_ATTRIBUTE) && !logoMotionReduced()
      host.removeAttribute(SPINNING)
      stopObserving()
      if (!mark || !settle || typeof progress !== 'number') {
        return
      }
      const from = progress * 360
      const step = logoStep(agentType) || 360
      const to = Math.ceil((from + 8) / step) * step
      mark.animate([{ rotate: `${from}deg` }, { rotate: `${to}deg` }], {
        duration: 520,
        easing: 'cubic-bezier(0.2, 0.6, 0.3, 1)'
      })
    }
  }, [running, agentType])
  return ref
}
