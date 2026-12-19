import { ease, FOLD_MS } from './glass-tree-selection'
import { bezier } from './glass-tree-geometry'
import { freeze } from './glass-tree-freeze'
import type { GlassRect } from './glass-tree-geometry'

// Project folds in the glass tree, after the V10 draft's branch fold: the real collapsed state is committed at once
// (the virtualizer drops the rows), and only what was on screen leaves as a frozen picture clipped from the bottom
// edge up while the rows below slide up with that edge. The picture carries no attributes, classes or ids (SVG ids
// are renamed), is inert and aria-hidden, takes no pointer hits, and is gone after one fold or at the next toggle.
// Unfolding reveals the returning rows under the same moving edge. Every frame reads the live layout (the
// virtualizer corrects its size estimates a frame or two after mounting), and a reversal starts from what is
// painted at that moment: row offsets, the picture's edge, a reveal's edge.

type Motion = {
  key: string
  collapsing: boolean
  edge: () => number
  /** The opacity its leaving picture or its entering rows are painted at now. */
  opacity: () => number
  stop: () => void
}
// The draft's branch rows: closing ones fade on the fold clock, slowly at first; opening ones fade in 220ms after 40ms.
const fadeOut = bezier(0.55, 0, 0.85, 0.4)
const fadeIn = bezier(0.25, 0.1, 0.25, 1)
const motions = new WeakMap<Element, Motion>()
let serial = 0

const rowKey = (el: Element): string => el.getAttribute('data-worktree-virtual-row-key') ?? ''
const virtualRows = (list: Element): HTMLElement[] =>
  Array.from(list.children).filter((el): el is HTMLElement =>
    el.hasAttribute('data-worktree-virtual-row')
  )

function viewportBottom(rowElement: Element): number {
  const scroller = rowElement.closest('[data-worktree-sidebar]')
  return scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight
}

/** The header's own rows: every virtual row up to the next header at its depth or above (a project group's nested
 *  project headers and their rows leave with it). */
function projectRows(rowElement: Element): HTMLElement[] {
  const out: HTMLElement[] = []
  const depth = Number(rowElement.getAttribute('data-worktree-header-depth') ?? 0)
  for (let el = rowElement.nextElementSibling; el; el = el.nextElementSibling) {
    if (!el.hasAttribute('data-worktree-virtual-row')) {
      continue
    }
    const nested = el.getAttribute('data-worktree-header-depth')
    if (
      el.hasAttribute('data-worktree-sticky-header') &&
      (nested === null || Number(nested) <= depth)
    ) {
      break
    }
    if (el instanceof HTMLElement) {
      out.push(el)
    }
  }
  return out
}

/** A row being revealed (a reversed fold) is painted only down to its own clip edge. */
function paintedBottom(row: HTMLElement): number {
  const b = row.getBoundingClientRect()
  const inset = /^inset\(\S+ \S+ ([\d.]+)px/.exec(getComputedStyle(row).clipPath)
  return b.bottom - (inset ? Number(inset[1]) : 0)
}

/** Fold or unfold a project header in the glass tree; `toggle` commits the real state. */
export function glassProjectToggle(
  rowElement: HTMLElement,
  list: HTMLElement,
  collapsing: boolean,
  toggle: () => void
): void {
  const key = rowKey(rowElement)
  const prev = motions.get(list)
  // Where a reversed fold's edge is painted now: the reveal continues from there.
  const revealFrom = prev && prev.key === key && prev.collapsing && !collapsing ? prev.edge() : 0
  // A reversal picks the fade up from where it is painted.
  const fadeFrom =
    prev && prev.key === key && prev.collapsing !== collapsing ? prev.opacity() : collapsing ? 1 : 0
  const painted = new Map<string, number>()
  // Rows are followed relative to the header: a fold near the end shortens the list, the browser scrolls it back,
  // and a stuck header comes down with its content.
  const headBottom = rowElement.getBoundingClientRect().bottom
  for (const el of virtualRows(list)) {
    painted.set(rowKey(el), el.getBoundingClientRect().top)
  }
  let ghost: { el: HTMLElement; height: number } | null = null
  if (collapsing) {
    const leaving = projectRows(rowElement)
    const active = document.activeElement
    if (active && leaving.some((row) => row.contains(active))) {
      // Focus goes back to the header before its rows leave, so it never sits in a row about to unmount.
      rowElement
        .querySelector<HTMLElement>('[data-repo-header-id], [tabindex]')
        ?.focus({ preventScroll: true })
    }
    ghost = freezeLeaving(rowElement, leaving)
  }
  prev?.stop()
  toggle()

  const touched = new Map<HTMLElement, number>()
  const t0 = performance.now()
  let raf = 0
  let u = 0
  let stopped = false
  const stop = (): void => {
    if (stopped) {
      return
    }
    stopped = true
    relayout.disconnect()
    cancelAnimationFrame(raf)
    window.clearTimeout(backstop)
    for (const el of touched.keys()) {
      el.style.translate = ''
      el.style.clipPath = ''
      el.style.opacity = ''
    }
    ghost?.el.remove()
    if (motions.get(list) === motion) {
      motions.delete(list)
    }
  }
  const opacityNow = (): number => {
    const elapsed = performance.now() - t0
    return collapsing
      ? fadeFrom * (1 - fadeOut(Math.min(1, elapsed / FOLD_MS)))
      : fadeFrom + (1 - fadeFrom) * fadeIn(Math.min(1, Math.max(0, (elapsed - 40) / 220)))
  }
  const place = (): void => {
    u = Math.min(1, (performance.now() - t0) / FOLD_MS)
    const e = ease(u)
    const fade = opacityNow()
    if (ghost) {
      // The frozen copies already carry the rows' own opacity (a reversed unfold), so the picture scales from 1.
      ghost.el.style.opacity = (fadeFrom > 0 ? fade / fadeFrom : 0).toFixed(3)
    }
    const top = rowElement.isConnected ? rowElement.getBoundingClientRect().bottom : null
    if (ghost) {
      // Real height under the live header, not a clip: the scroll range shrinks with the picture as in a real
      // fold, so nothing is held open and then dropped when the picture goes.
      ghost.el.style.height = `${(ghost.height * (1 - e)).toFixed(2)}px`
      const holder = ghost.el.offsetParent
      if (top !== null && holder) {
        ghost.el.style.top = `${(top - holder.getBoundingClientRect().top).toFixed(2)}px`
      }
    }
    if (top !== null) {
      const live = virtualRows(list)
        .filter((el) => el !== rowElement)
        .map((el) => ({
          el,
          layout: el.getBoundingClientRect().top - (touched.get(el) ?? 0),
          h: el.offsetHeight
        }))
        .filter((x) => x.layout >= top - 1)
      const entering = live.filter((x) => !painted.has(rowKey(x.el)))
      const reach = entering.length
        ? Math.min(viewportBottom(rowElement), Math.max(...entering.map((x) => x.layout + x.h))) -
          top
        : 0
      const edge = revealFrom + (Math.max(reach, revealFrom) - revealFrom) * e
      for (const { el, layout, h } of live) {
        const from = painted.get(rowKey(el))
        if (from !== undefined) {
          const off = (from - headBottom - (layout - top)) * (1 - e)
          touched.set(el, off)
          el.style.translate = Math.abs(off) < 0.05 ? '' : `0 ${off.toFixed(2)}px`
        } else if (!collapsing) {
          const shown = Math.max(0, Math.min(h, edge - (layout - top)))
          touched.set(el, 0)
          el.style.clipPath = shown >= h ? '' : `inset(0 0 ${(h - shown).toFixed(2)}px 0)`
          el.style.opacity = fade >= 0.999 ? '' : fade.toFixed(3)
        }
      }
    }
    // Our own writes are not news.
    relayout.takeRecords()
  }
  // The list can lay its rows out again after toggle() within the same frame (a commit from its measuring): place
  // them again before that frame paints, or followers show one frame at their unfolded spot.
  const relayout = new MutationObserver((records) => {
    if (!stopped && records.some((r) => r.target === list || r.target.parentElement === list)) {
      place()
    }
  })
  relayout.observe(list, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['style']
  })
  const frame = (): void => {
    raf = 0
    if (stopped) {
      return
    }
    place()
    if (u < 1) {
      raf = requestAnimationFrame(frame)
    } else {
      stop()
    }
  }
  const motion: Motion = {
    key,
    collapsing,
    edge: () => (ghost ? ghost.height * (1 - ease(u)) : 0),
    opacity: opacityNow,
    stop
  }
  motions.set(list, motion)
  // A backstop if frames stop (a hidden window): nothing is left offset, clipped or frozen.
  const backstop = window.setTimeout(stop, FOLD_MS + 400)
  frame()
}

function freezeLeaving(
  rowElement: Element,
  leaving: HTMLElement[]
): { el: HTMLElement; height: number } | null {
  const content = rowElement.closest<HTMLElement>('[data-worktree-sidebar-content]')
  const holder = content?.querySelector<HTMLElement>(
    ':scope > [data-glass-tree-layer] > [data-glass-ghosts]'
  )
  if (!content || !holder) {
    return null
  }
  const top = rowElement.getBoundingClientRect().bottom
  const bottom = viewportBottom(rowElement)
  const visible = leaving.filter((row) => {
    const b = row.getBoundingClientRect()
    return b.bottom > top && b.top < bottom && b.height > 0
  })
  if (!visible.length) {
    // Nothing of it on screen (scrolled away, or under a stuck header): only the committed state changes.
    return null
  }
  const cr = content.getBoundingClientRect()
  const height = Math.max(0, Math.min(Math.max(...visible.map(paintedBottom)), bottom) - top)
  const ghost = document.createElement('div')
  ghost.setAttribute('data-glass-fold-ghost', '')
  ghost.setAttribute('aria-hidden', 'true')
  ghost.inert = true
  ghost.style.cssText = `position:absolute;left:0;top:${(top - cr.top).toFixed(2)}px;width:${cr.width.toFixed(2)}px;height:${height.toFixed(2)}px;overflow:hidden;pointer-events:none;`
  const suffix = `-gt-fold-${++serial}`
  // The tree layer's workspace glass under the leaving rows leaves with them. The selection is not copied: the live
  // one follows this picture's edge (below), so it is never drawn twice.
  const layer = holder.parentElement
  const under = layer ? Array.from(layer.querySelectorAll<HTMLElement>('[data-glass-group]')) : []
  const selection = layer
    ? Array.from(
        layer.querySelectorAll<HTMLElement>(
          '[data-glass-select]:not([data-mode="none"]), [data-glass-marker]:not([data-mode="none"])'
        )
      )
    : []
  const tookSelection = selection.some((el) => {
    const b = el.getBoundingClientRect()
    return b.bottom > top + 1 && b.top < top + height
  })
  const place = (el: Element, copy: HTMLElement, sized: boolean): void => {
    const b = el.getBoundingClientRect()
    copy.style.position = 'absolute'
    copy.style.left = `${(b.left - cr.left).toFixed(2)}px`
    copy.style.top = `${(b.top - top).toFixed(2)}px`
    if (sized) {
      copy.style.width = `${b.width.toFixed(2)}px`
      copy.style.height = `${b.height.toFixed(2)}px`
    }
    copy.style.margin = '0'
    copy.style.transform = 'none'
    copy.style.translate = 'none'
    ghost.append(copy)
  }
  for (const el of under) {
    const b = el.getBoundingClientRect()
    if (b.bottom <= top + 1 || b.top >= top + height || b.height <= 0) {
      continue
    }
    place(el, freeze(el, suffix), false)
  }
  for (const row of visible) {
    place(row, freeze(row, suffix), true)
  }
  holder.append(ghost)
  if (tookSelection) {
    // The live selection rides this picture's edge into the project's marker, as a clipped row would.
    const top0 = top - cr.top
    const follow = (r: GlassRect): GlassRect | null => {
      if (!ghost.isConnected) {
        return null
      }
      // The picture's edge from the live header, not its last written top: in a frame where the list clamps its
      // scroll (a stuck project folding near the end), the layer can place before this fold re-pins the picture.
      const gt = rowElement.isConnected
        ? rowElement.getBoundingClientRect().bottom - content.getBoundingClientRect().top
        : Number.parseFloat(ghost.style.top)
      const bottom = Math.min(r.top + gt - top0 + r.height, gt + ghost.offsetHeight)
      const shifted = Math.min(r.top + gt - top0, bottom)
      return { ...r, top: shifted, height: Math.max(0, bottom - shifted) }
    }
    content.dispatchEvent(new CustomEvent('glass-tree-fold-ghost', { detail: { follow } }))
  }
  return { el: ghost, height }
}
