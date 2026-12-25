// What a reader does to the text itself, apart from scrolling it: a press, a selection, an opened row.

import { useCallback, useEffect, useEffectEvent, useRef, type RefObject } from 'react'
import { isSelectionChangeFromCopyClamp } from '../../../../../../shared/native-chat/input/quotes/native-chat-quote-selection'
import { readPrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import {
  geometryOf,
  hasMeasurableViewport,
  isNearBottom,
  NATIVE_CHAT_FOLLOW_REARM_PX
} from './native-chat-autoscroll'

/** On the control that opens a running tool or thought. */
const DISCLOSURE_SELECTOR = '[data-flow-disclosure]'
/** Past the disclosure's own height transition. */
const DISCLOSURE_SETTLES_MS = 320
/** A selection this soon after input is the reader's; otherwise a redraw put it back. */
const SELECTION_INPUT_MS = 500

function selectionWithin(scroller: HTMLElement): boolean {
  const selection = scroller.ownerDocument.getSelection()
  return (
    selection !== null &&
    !selection.isCollapsed &&
    selection.anchorNode !== null &&
    scroller.contains(selection.anchorNode)
  )
}

export type NativeChatReaderHolds = {
  /** The view stays where it is for now, though the reader may still be following. */
  isHeld: () => boolean
  isDisclosing: () => boolean
  /** The view's place when the press now down began; null with nothing pressed. */
  pressedTop: () => number | null
  release: () => void
}

export function useNativeChatReaderHolds({
  scrollRef,
  isVisible,
  followingRef,
  onHold,
  onResume,
  onLeave,
  onReturn
}: {
  scrollRef: RefObject<HTMLDivElement | null>
  isVisible: boolean
  followingRef: RefObject<boolean>
  onHold: () => void
  /** The hold ended with the reader still following. */
  onResume: () => void
  onLeave: () => void
  /** A selection that ended following is gone, with the view still at the end. */
  onReturn: () => void
}): NativeChatReaderHolds {
  const pressedTopRef = useRef<number | null>(null)
  const disclosureTimerRef = useRef<number | null>(null)
  const inputAtRef = useRef(Number.NEGATIVE_INFINITY)
  const leftBySelectionRef = useRef(false)

  const release = useCallback(() => {
    pressedTopRef.current = null
    leftBySelectionRef.current = false
    if (disclosureTimerRef.current !== null) {
      window.clearTimeout(disclosureTimerRef.current)
      disclosureTimerRef.current = null
    }
  }, [])
  const isDisclosing = useCallback(() => disclosureTimerRef.current !== null, [])
  const pressedTop = useCallback(() => pressedTopRef.current, [])
  const isHeld = useCallback(
    () => pressedTopRef.current !== null || disclosureTimerRef.current !== null,
    []
  )

  const atEnd = (): boolean => {
    const scroller = scrollRef.current
    return (
      hasMeasurableViewport(scroller) &&
      isNearBottom(geometryOf(scroller), NATIVE_CHAT_FOLLOW_REARM_PX)
    )
  }
  const press = useEffectEvent(() => {
    inputAtRef.current = performance.now()
    if (followingRef.current && scrollRef.current) {
      pressedTopRef.current = scrollRef.current.scrollTop
      onHold()
    }
  })
  const unpress = useEffectEvent(() => {
    if (pressedTopRef.current === null) {
      return
    }
    inputAtRef.current = performance.now()
    pressedTopRef.current = null
    if (followingRef.current && !isHeld()) {
      onResume()
    }
  })
  const disclose = useEffectEvent((event: MouseEvent) => {
    const trigger =
      event.target instanceof Element ? event.target.closest(DISCLOSURE_SELECTOR) : null
    if (!trigger || !followingRef.current) {
      return
    }
    const closes = trigger.getAttribute('aria-expanded') === 'true'
    if (disclosureTimerRef.current !== null) {
      window.clearTimeout(disclosureTimerRef.current)
    }
    disclosureTimerRef.current = window.setTimeout(
      () => {
        disclosureTimerRef.current = null
        if (!followingRef.current) {
          return
        }
        if (closes || atEnd()) {
          onResume()
        } else {
          onLeave()
        }
      },
      readPrefersReducedMotion() ? 50 : DISCLOSURE_SETTLES_MS
    )
    onHold()
  })
  const selectionChanged = useEffectEvent((event: Event) => {
    const scroller = scrollRef.current
    if (!scroller) {
      return
    }
    if (!selectionWithin(scroller)) {
      if (leftBySelectionRef.current) {
        leftBySelectionRef.current = false
        if (!followingRef.current && atEnd()) {
          onReturn()
        }
      }
      return
    }
    if (
      !followingRef.current ||
      (pressedTopRef.current === null &&
        performance.now() - inputAtRef.current > SELECTION_INPUT_MS) ||
      isSelectionChangeFromCopyClamp(scroller.ownerDocument, event)
    ) {
      return
    }
    onLeave()
    leftBySelectionRef.current = true
  })

  useEffect(() => {
    const scroller = scrollRef.current
    if (!isVisible || !scroller) {
      return
    }
    const document = scroller.ownerDocument
    const listening = new AbortController()
    const passive = { capture: true, passive: true, signal: listening.signal }
    scroller.addEventListener('pointerdown', () => press(), passive)
    scroller.addEventListener('touchstart', () => press(), passive)
    scroller.addEventListener('click', (event) => disclose(event), passive)
    // A browser pan cancels the pointer while the finger stays down; its touchend ends that press.
    document.addEventListener('pointerup', () => unpress(), passive)
    document.addEventListener(
      'pointercancel',
      (event) => {
        if (event.pointerType !== 'touch') {
          unpress()
        }
      },
      passive
    )
    // A scrollbar drag ends without a pointerup; the next buttonless move tells.
    document.addEventListener(
      'pointermove',
      (event) => {
        if (event.buttons === 0) {
          unpress()
        }
      },
      passive
    )
    document.addEventListener('touchend', () => unpress(), passive)
    document.addEventListener('touchcancel', () => unpress(), passive)
    document.addEventListener(
      'keydown',
      () => {
        inputAtRef.current = performance.now()
      },
      passive
    )
    document.addEventListener('selectionchange', (event) => selectionChanged(event), {
      signal: listening.signal
    })
    return () => {
      listening.abort()
      release()
    }
  }, [isVisible, release, scrollRef])

  return { isHeld, isDisclosing, pressedTop, release }
}
