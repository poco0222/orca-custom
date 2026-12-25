import { useLayoutEffect, useRef, type RefObject } from 'react'
import { readPrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import { useThemeStudioOpen } from './theme-studio-open'

const LEAVE_MS = 130
const LEAVING_ATTRIBUTE = 'data-ts-leaving'

/** Fades out an inert copy, so the closing panel itself lets go of keys, clicks and trials at once. */
export function usePanelLeave(
  hostRef: RefObject<HTMLDivElement | null>
): RefObject<HTMLElement | null> {
  const panelRef = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const panel = panelRef.current
    const host = hostRef.current
    host?.querySelector(`[${LEAVING_ATTRIBUTE}]`)?.remove()
    return () => {
      // Still open: the whole picker is going away, or a development remount.
      if (panel && host && !useThemeStudioOpen.getState().opener) {
        leave(panel, host)
      }
    }
  }, [hostRef])
  return panelRef
}

function leave(panel: HTMLElement, host: HTMLElement): void {
  if (
    readPrefersReducedMotion() ||
    document.documentElement.hasAttribute('data-reduce-effects') ||
    typeof panel.animate !== 'function'
  ) {
    return
  }
  const { opacity, transform } = getComputedStyle(panel)
  const copy = panel.cloneNode(true)
  if (!(copy instanceof HTMLElement)) {
    return
  }
  copy.removeAttribute('id')
  copy.removeAttribute('role')
  copy.removeAttribute('aria-label')
  copy.setAttribute('aria-hidden', 'true')
  copy.setAttribute(LEAVING_ATTRIBUTE, '')
  copy.inert = true
  host.prepend(copy)
  copy.scrollTop = panel.scrollTop
  // From where it is: a panel closed while still opening doesn't jump to full size first.
  const fade = copy.animate(
    [
      { opacity, transform },
      { opacity: 0, transform: 'scale(0.95)' }
    ],
    { duration: LEAVE_MS, easing: 'ease-in', fill: 'forwards' }
  )
  const remove = (): void => copy.remove()
  fade.finished.then(remove, remove)
}
