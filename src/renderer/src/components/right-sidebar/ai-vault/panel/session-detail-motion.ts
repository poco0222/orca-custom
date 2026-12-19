// Each row contributes its own offset to later rows. Overlapping toggles
// compose without cancelling the motion above them or remeasuring every frame.
export function attachSessionDetailMotion(panel: HTMLDivElement | null) {
  if (!panel) {
    return
  }
  const root = panel.ownerDocument.documentElement
  const active = new Map<HTMLElement, { stop: () => void; visibleHeight: () => number }>()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let pending: MutationObserver | undefined
  function capture(event: MouseEvent) {
    if (!(event.target instanceof Element)) {
      return
    }
    const row = event.target.closest<HTMLElement>('.ai-vault-session-row > div')
    if (
      !row?.parentElement ||
      !row.closest('[data-right-sidebar-panel]') ||
      reduced.matches ||
      root.hasAttribute('data-reduce-effects')
    ) {
      return
    }
    const toggle = row.querySelector('[data-testid="ai-vault-session-toggle-details"]')
    if (!toggle || !getComputedStyle(row).getPropertyValue('--r4-ease')) {
      return
    }
    if (event.target.closest('button') && !toggle.contains(event.target)) {
      return
    }
    const previous = toggle.ariaExpanded
    const item = row.parentElement
    const height = item.offsetHeight
    const running = active.get(item)
    const from = running ? running.visibleHeight() : height
    const clone = previous === 'true' ? row.cloneNode(true) : null
    const snapshot = clone instanceof HTMLElement ? clone : null
    pending?.disconnect()
    pending = new MutationObserver(() => {
      if (!toggle.isConnected || previous === toggle.ariaExpanded) {
        return
      }
      pending?.disconnect()
      running?.stop()
      const to = item.offsetHeight
      const delta = from - to
      if (Math.abs(delta) < 1) {
        return
      }
      const timing = { duration: delta < 0 ? 270 : 205, easing: 'cubic-bezier(.29,.36,.22,1)' }
      // React removes details immediately. Keep just the outgoing pixels below
      // the live header, outside the measured flow and keyboard navigation.
      if (snapshot) {
        snapshot.inert = true
        snapshot.setAttribute('aria-hidden', 'true')
        snapshot.style.cssText = `position:absolute;top:0;height:${height}px;pointer-events:none`
        for (const el of snapshot.querySelectorAll('[id],[data-testid]')) {
          el.removeAttribute('id')
          el.removeAttribute('data-testid')
        }
        item.append(snapshot)
      }
      const full = snapshot ? height : to
      const top = snapshot ? to : 0
      const clip = (h: number) => `inset(${top}px 0 ${full - h}px round 10px)`
      const edge = (snapshot || row).animate({ clipPath: [clip(from), clip(to)] }, timing)
      const effects = [edge]
      for (
        let node = item.nextElementSibling;
        node?.classList.contains('absolute');
        node = node.nextElementSibling
      ) {
        effects.push(
          node.animate(
            { transform: [`translateY(${delta}px)`, 'translateY(0px)'] },
            { ...timing, composite: 'add' }
          )
        )
      }
      for (const effect of effects) {
        effect.startTime = item.ownerDocument.timeline.currentTime
      }
      function stop() {
        edge.onfinish = null
        for (const effect of effects) {
          effect.cancel()
        }
        snapshot?.remove()
        active.delete(item)
      }
      active.set(item, {
        stop,
        visibleHeight: () => from - delta * (edge.effect?.getComputedTiming().progress ?? 1)
      })
      edge.onfinish = stop
    })
    pending.observe(toggle, { attributes: true, attributeFilter: ['aria-expanded'] })
  }
  panel.addEventListener('click', capture, true)
  return () => {
    panel.removeEventListener('click', capture, true)
    pending?.disconnect()
    for (const motion of active.values()) {
      motion.stop()
    }
  }
}
