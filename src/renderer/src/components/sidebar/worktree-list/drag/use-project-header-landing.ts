import { useCallback, useEffect, useMemo, useRef } from 'react'
import { flushSync } from 'react-dom'
import { supersedeVirtualizedScrollAnchorRestore } from '@/lib/list-interaction/virtualized-scrolling/requestVirtualizedScrollAnchorRecord'
import { animateSectionToggle } from '../rows/animate-section-toggle'

// A refused or lost save must not leave the project folded in a slot it never got.
const LANDING_LIMIT_MS = 1000

/**
 * A moved project stays folded in the slot it was dropped on until the saved order draws it there, then unfolds in
 * place. Unfolding on release would first show the old order whenever the save is asynchronous.
 */
export function useProjectHeaderLanding(
  getContainer: () => HTMLElement | null,
  settle: () => void
): { begin: (rowKey: string) => void; finish: () => void; isLanding: () => boolean } {
  const landingRef = useRef<{ rowKey: string; timer: number } | null>(null)
  const latestRef = useRef({ getContainer, settle })
  useEffect(() => {
    latestRef.current = { getContainer, settle }
  }, [getContainer, settle])
  useEffect(() => () => window.clearTimeout(landingRef.current?.timer), [])

  const begin = useCallback((rowKey: string) => {
    const timer = window.setTimeout(() => {
      landingRef.current = null
      supersedeVirtualizedScrollAnchorRestore(latestRef.current.getContainer())
      latestRef.current.settle()
    }, LANDING_LIMIT_MS)
    landingRef.current = { rowKey, timer }
  }, [])

  const finish = useCallback(() => {
    const landing = landingRef.current
    if (!landing) {
      return
    }
    window.clearTimeout(landing.timer)
    landingRef.current = null
    // Called from a layout effect, where React cannot flush; a microtask still runs before the paint.
    queueMicrotask(() => {
      const container = latestRef.current.getContainer()
      // Unfolding must not replay an anchor taken on the folded or the old order.
      supersedeVirtualizedScrollAnchorRestore(container)
      const unfold = (): void => flushSync(latestRef.current.settle)
      const row = container?.querySelector(
        `[data-worktree-virtual-row-key="${CSS.escape(landing.rowKey)}"]`
      )
      if (row) {
        animateSectionToggle({ currentTarget: row }, true, unfold)
      } else {
        unfold()
      }
    })
  }, [])

  const isLanding = useCallback(() => landingRef.current !== null, [])
  return useMemo(() => ({ begin, finish, isLanding }), [begin, finish, isLanding])
}
