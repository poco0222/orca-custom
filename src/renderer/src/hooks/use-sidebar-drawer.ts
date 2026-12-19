import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

// Keep the panel at its full width until it has slid out, including on rapid reversals.
export function useSidebarDrawer(
  ref: RefObject<HTMLDivElement | null>,
  open: boolean,
  side: 'left' | 'right',
  width: number
): boolean {
  const [retained, setRetained] = useState(open)
  const previous = useRef(side === 'right' ? false : open)
  const running = useRef<Animation | null>(null)

  useLayoutEffect(() => {
    const node = ref.current
    const changed = previous.current !== open
    previous.current = open
    const active = running.current
    running.current = null
    const margin = side === 'left' ? 'marginLeft' : 'marginRight'
    const current = node && active ? Number.parseFloat(getComputedStyle(node)[margin]) : null
    active?.cancel()
    if (open) {
      setRetained(true)
    }
    if (
      !node ||
      !changed ||
      !node.animate ||
      width <= 0 ||
      document.documentElement.hasAttribute('data-reduce-effects') ||
      !document.documentElement.matches(
        '[data-glass-theme="orca:iris"], [data-glass-theme="orca:dusk"]'
      ) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      if (!open) {
        setRetained(false)
      }
      return
    }
    const inset = Number.parseFloat(getComputedStyle(node)[margin]) || 0
    const start = current ?? (open ? -width : inset)
    const end = open ? inset : -width
    const frame = (offset: number) => ({
      width: `${width}px`,
      [margin]: `${offset}px`,
      ...(side === 'left' ? { clipPath: `inset(0 0 0 ${-offset}px)` } : {})
    })
    const animation = node.animate([frame(start), frame(end)], {
      duration: (open ? 255 : 210) * Math.sqrt(Math.abs(end - start) / width),
      easing: 'cubic-bezier(.25,.75,.25,1)',
      fill: 'both'
    })
    running.current = animation
    const column = side === 'left' && !open ? node.closest('[data-app-left-column]') : null
    column?.setAttribute('data-sliding-out', '')
    animation.onfinish = () => {
      if (running.current !== animation) {
        return
      }
      if (open) {
        animation.cancel()
        running.current = null
      } else {
        column?.removeAttribute('data-sliding-out')
        setRetained(false)
      }
    }
    return () => column?.removeAttribute('data-sliding-out')
  }, [ref, open, side, width])

  // Keep the final frame until React removes the open panel's negative edge inset.
  useLayoutEffect(() => {
    if (!retained && !open) {
      running.current?.cancel()
      running.current = null
    }
  }, [retained, open])
  useLayoutEffect(() => () => running.current?.cancel(), [])
  return open || retained
}
