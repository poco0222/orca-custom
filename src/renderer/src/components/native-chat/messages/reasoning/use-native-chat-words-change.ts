import { useLayoutEffect, useRef, type RefObject } from 'react'
import { readPrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'

const RISE = {
  duration: 360,
  easing: 'cubic-bezier(0.22, 0.8, 0.3, 1)'
}
const LEAVE = { duration: 200, easing: 'ease-out' }

/** Lets new words rise in while the last ones fade where they stood, so the line never blinks empty.
 *  `kind` stands for the words when they count down in place. */
export function useNativeChatWordsChange(
  words: string,
  kind = words
): {
  shownRef: RefObject<HTMLSpanElement | null>
  goneRef: RefObject<HTMLSpanElement | null>
} {
  const shownRef = useRef<HTMLSpanElement | null>(null)
  const goneRef = useRef<HTMLSpanElement | null>(null)
  const last = useRef<{ words: string; kind: string } | null>(null)
  useLayoutEffect(() => {
    const before = last.current
    last.current = { words, kind }
    const shown = shownRef.current
    const gone = goneRef.current
    if (before?.kind === kind || !shown || typeof shown.animate !== 'function') {
      return
    }
    if (
      readPrefersReducedMotion() ||
      document.documentElement.hasAttribute('data-reduce-effects')
    ) {
      return
    }
    // A line going silent has often moved below the row that took its place; nothing fades there.
    if (!words) {
      return
    }
    shown.animate({ opacity: [0, 1], transform: ['translateY(5px)', 'none'] }, RISE)
    if (before?.words && gone) {
      // Painted by CSS from the attribute: not text to find, copy or announce.
      gone.dataset.words = before.words
      gone.hidden = false
      const leaving = gone.animate(
        { opacity: [1, 0], transform: ['none', 'translateY(-4px)'] },
        LEAVE
      )
      const hide = (): void => {
        if (gone.dataset.words === before.words) {
          gone.hidden = true
        }
      }
      leaving.finished.then(hide, hide)
    }
  }, [kind, words])
  return { shownRef, goneRef }
}
