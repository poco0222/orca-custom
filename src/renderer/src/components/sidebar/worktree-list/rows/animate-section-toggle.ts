import { glassProjectToggle } from '../../glass-tree/glass-tree-project-fold'

export function animateSectionToggle(
  event: React.MouseEvent | React.KeyboardEvent,
  isHeaderCollapsed: boolean,
  toggle: () => void
): void {
  const rowElement = event.currentTarget.closest('[data-worktree-virtual-row]')
  const list = rowElement?.parentElement
  const animate =
    list &&
    rowElement &&
    document.documentElement.matches(
      ':is([data-glass-theme],[data-auto-iris]):not([data-reduce-effects])'
    ) &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  // Why: the glass tree folds a project the way the V10 draft folds a branch (leaving rows clipped, entering rows
  // revealed under one moving edge); other themes keep the slide-and-fade below.
  if (animate && rowElement instanceof HTMLElement && rowElement.closest('[data-glass-tree]')) {
    glassProjectToggle(rowElement, list, !isHeaderCollapsed, toggle)
    return
  }
  const positions = new Map<Element, number>()
  if (animate) {
    for (const item of list.children) {
      if (item.hasAttribute('data-worktree-virtual-row')) {
        positions.set(item, item.getBoundingClientRect().top)
      }
    }
  }
  toggle()
  if (animate) {
    requestAnimationFrame(() => {
      if (!rowElement.isConnected) {
        return
      }
      const edge = rowElement.getBoundingClientRect().bottom
      const frames = Array.from(list.children)
        .filter((el) => el.hasAttribute('data-worktree-virtual-row'))
        .map((el) => ({ el, box: el.getBoundingClientRect() }))
      for (const { el, box } of frames) {
        if (el === rowElement || box.top < edge - 1) {
          continue
        }
        const before = positions.get(el)
        const timing = { duration: 280, easing: 'cubic-bezier(.33,0,.2,1)' }
        if (before === undefined && isHeaderCollapsed) {
          el.animate(
            [
              { opacity: 0, translate: '0 -6px' },
              { opacity: 1, translate: 'none' }
            ],
            timing
          )
        } else if (before !== undefined && Math.abs(before - box.top) > 1) {
          el.animate([{ translate: `0 ${before - box.top}px` }, { translate: 'none' }], timing)
        }
      }
    })
  }
}
