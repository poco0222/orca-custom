import { useEffect, useRef, type RefObject } from 'react'
import { closeThemeStudio, useThemeStudioOpen } from './theme-studio-open'

/** Closes the picker on Escape or a click elsewhere, and hands focus back to what opened it. */
export function usePanelDismissal(
  hostRef: RefObject<HTMLDivElement | null>,
  onWindowBlur: () => void
): void {
  const blurRef = useRef(onWindowBlur)
  useEffect(() => {
    blurRef.current = onWindowBlur
  })
  useEffect(() => {
    const { opener } = useThemeStudioOpen.getState()
    const close = (refocus: boolean): void => {
      const inside = hostRef.current?.contains(document.activeElement) ?? false
      closeThemeStudio()
      if (refocus || inside) {
        opener?.focus({ preventScroll: true })
      }
    }
    // Capture on window: Escape closes only this panel, before Settings or a terminal sees it.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault()
        event.stopImmediatePropagation()
        close(true)
      }
    }
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target instanceof Node ? event.target : null
      if (!hostRef.current?.contains(target) && !opener?.contains(target)) {
        close(false)
      }
    }
    const onBlur = (): void => {
      blurRef.current()
      // Clicks inside an embedded page never reach this window as pointer events.
      if (document.activeElement?.matches('webview, iframe')) {
        close(false)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [hostRef])
}
