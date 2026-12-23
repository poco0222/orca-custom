const strip = '[data-tab-strip-scroller], [data-compact-agent-list]'
const active =
  '[data-tab-id][data-active="true"], [data-workspace-agent-row][data-focused-agent-pane="true"]'

// The glass tree moves its own single selection layer; the tab strip keeps this glide.
const rows = '[data-tab-id], [data-workspace-agent-row]:not([data-glass-tree] *)'

// Past a few tabs the plate would streak over unrelated titles, so it fades in where it lands.
const MAX_GLIDE_X = 480
const MAX_GLIDE_Y = 110

type Pose = { dx: number; dy: number; scale: number; opacity: number }
const atRest: Pose = { dx: 0, dy: 0, scale: 1, opacity: 1 }

const running = new Map<Element, { from: Pose; animation: Animation; shownAt: number }>()

// The compositor keeps gliding while the switch renders; this is about when the new frame reaches the screen.
const PRESENT_LEAD_MS = 16
const EASE_OUT = 'cubic-bezier(.23,1,.32,1)'

/** Stops a plate's glide and returns the pose it is shown in, relative to its own row. */
function takePose(row: Element): Pose {
  const glide = running.get(row)
  if (!glide) {
    return atRest
  }
  running.delete(row)
  const { animation, from, shownAt } = glide
  // Why wall time: during a slow switch the animation's own clock is stale and its start may not be reported yet.
  const startedAt = typeof animation.startTime === 'number' ? animation.startTime : shownAt
  animation.currentTime = performance.now() + PRESENT_LEAD_MS - startedAt
  const progress = animation.effect?.getComputedTiming().progress ?? 1
  animation.cancel()
  const mix = (start: number, end: number): number => start + (end - start) * progress
  return {
    dx: mix(from.dx, 0),
    dy: mix(from.dy, 0),
    scale: mix(from.scale, 1),
    opacity: mix(from.opacity, 1)
  }
}

function play(row: HTMLElement, from: Pose, duration: number, easing: string): void {
  // The row's ::before draws parent/child connectors. Only move the decorative backplate.
  const animation = row.animate(
    [
      {
        transform: `translate(${from.dx}px, ${from.dy}px) scaleX(${from.scale})`,
        opacity: from.opacity
      },
      { transform: 'none', opacity: 1 }
    ],
    { id: 'oc-selection', pseudoElement: '::after', duration, easing }
  )
  running.set(row, { from, animation, shownAt: performance.now() + PRESENT_LEAD_MS })
  animation.onfinish = () => {
    if (running.get(row)?.animation === animation) {
      running.delete(row)
    }
  }
}

/** Rows whose plate was on screen before the switches now waiting for the next frame, by list. */
const waiting = new Map<Element, Element>()
let frame = 0

export function stopSelectionGlides(): void {
  cancelAnimationFrame(frame)
  frame = 0
  waiting.clear()
  running.forEach(({ animation }) => animation.cancel())
  running.clear()
}

/** Carries the selection plate from where `old` shows it to the row selected by the next frame. */
export function glideSelection(old: Element): void {
  const group = old.closest(strip)
  if (!group || !old.matches(rows)) {
    return
  }
  // Several switches can land in one frame; only the first row's plate was ever painted.
  if (!waiting.has(group)) {
    waiting.set(group, old)
  }
  frame ||= requestAnimationFrame(() => {
    frame = 0
    const switches = [...waiting]
    waiting.clear()
    switches.forEach(([list, row]) => glide(list, row))
  })
}

function glide(group: Element, old: Element): void {
  if (old.matches(active)) {
    return
  }
  const pose = takePose(old)
  const next = group.querySelector<HTMLElement>(active)
  if (
    !old.isConnected ||
    !next ||
    next.closest(strip) !== group ||
    next.matches(':focus-visible, [data-unfocused-split-group] *, [data-sidebar-tinted] *')
  ) {
    return
  }
  const from = old.getBoundingClientRect()
  const to = next.getBoundingClientRect()
  if (!to.width || !from.width) {
    return
  }
  // A selected tab scrolled out of view was docked at the strip's edge, and loses that on deselect.
  const view = group.getBoundingClientRect()
  const left = old.hasAttribute('data-tab-id')
    ? Math.max(view.left, Math.min(from.left, view.right - from.width))
    : from.left
  const dx = left + pose.dx - to.left
  const dy = from.top + pose.dy - to.top
  if (!dx && !dy) {
    return
  }
  const far = Math.abs(dx) > Math.min(group.clientWidth, MAX_GLIDE_X) || Math.abs(dy) > MAX_GLIDE_Y
  if (far || (next.hasAttribute('data-glass-state') && (dx || Math.abs(dy) > 36))) {
    play(next, { ...atRest, opacity: 0.2 }, 160, 'ease-out')
    return
  }
  play(
    next,
    { dx, dy, scale: (from.width * pose.scale) / to.width, opacity: pose.opacity },
    225,
    EASE_OUT
  )
}
