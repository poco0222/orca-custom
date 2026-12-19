import { createContext, useContext, useLayoutEffect, useRef } from 'react'
import { cn } from '@/lib/class-names'

// An inherited width on the app root restyles every open pane when the sidebar toggles.
export const CollapsedSidebarHeaderWidthContext = createContext(0)

export function CollapsedSidebarHeaderSpacer({
  className,
  expanded = false
}: {
  className?: string
  expanded?: boolean
}): React.JSX.Element {
  const width = useContext(CollapsedSidebarHeaderWidthContext)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const spacer = ref.current
    const left = spacer
      ?.closest('[data-shell-card]')
      ?.querySelector<HTMLElement>('[data-app-left-column]')
    const controls = left?.querySelector<HTMLElement>('.titlebar-left > div')
    if (
      !spacer ||
      !left ||
      !controls ||
      !document.documentElement.matches(
        '[data-glass-theme="orca:iris"], [data-glass-theme="orca:dusk"]'
      )
    ) {
      return
    }
    // Only the part of the titlebar protruding past the moving drawer needs space.
    const update = () => {
      spacer.style.width = `${Math.max(0, controls.scrollWidth - left.offsetWidth)}px`
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(left)
    observer.observe(controls)
    return () => observer.disconnect()
  }, [expanded, width])
  return (
    <div ref={ref} className={cn('shrink-0', className)} style={{ width: expanded ? 0 : width }} />
  )
}
