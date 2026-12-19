// One selection for the whole glass tree, drawn per frame: the glass on the current row or a short marker in the
// nearest visible parent; on a holder change it travels from where it is drawn to the target, so it stays continuous.
import {
  FOLD_MS,
  addRect,
  crossesSubRows,
  diffRect,
  carried,
  ease,
  lerp,
  lerpRect,
  reducedMotion,
  resolveHolder,
  smooth,
  travelMs,
  targetRect,
  type GlassContext,
  type GlassHolder,
  type GlassRect
} from './glass-tree-geometry'

export { FOLD_MS, ease, reducedMotion, glassRowKey, resolveHolder } from './glass-tree-geometry'
export type { GlassRect, GlassHolder, GlassContext } from './glass-tree-geometry'

// Row-to-row glides run 1.5x faster (clock and speed cap); a row-to-marker move keeps the fold's clock it fades with.
const GLIDE = 1.5

type Ops = { g: number; a: number }
type OpOffset = { init: Ops | null; g: number; a: number }
type State = {
  r: GlassRect | null
  holder: GlassHolder | null
  sig: string | null
  mode: GlassHolder['mode'] | null
  from: GlassRect | null
  src: GlassHolder | null
  offset: GlassRect | null
  /** Unfold: start gap to the target, closed while riding the target as its rows open. */
  ride?: GlassRect | null
  t0: number
  dur: number
  kind: 'tween' | 'fold' | 'unfold' | 'step'
  widenLast: boolean
  minLeft: number | null
  gl: number | null
  ax: number | null
  dgl: number
  dax: number
  opOff: OpOffset | null
  drawnGl: number | null
  drawnAx: number | null
  drawnOps: Ops | null
  foldUntil: number
  /** A source whose rows left with a project fold: it rides the fold's edge instead of vanishing. */
  pin: { key: string; base: GlassRect; follow: GlassFollow } | null
}

/** Where a rect drawn in leaving rows is now: moved and clipped with the fold's frozen picture, or null once gone. */
export type GlassFollow = (r: GlassRect) => GlassRect | null

export type GlassView = {
  glass: HTMLElement
  /** The glass shape inside the selection element; it can start left of the row (a widening cross-level move). */
  glassInner: HTMLElement
  arc: HTMLElement
  /** Where the arc shape sits inside the marker element. */
  arcInner: HTMLElement
}

export type SelectionDriver = {
  frame: (now: number) => boolean
  noteFold: (now: number) => void
  holder: () => GlassHolder | null
  /** The current selection's rows are leaving with a project fold: follow them until the picture is gone. */
  follow: (fn: GlassFollow) => void
}

/** The V10 driver on the real list. Call frame() each animation frame while it returns true. */
export function createSelectionDriver(
  content: HTMLElement,
  view: GlassView,
  context: () => GlassContext
): SelectionDriver {
  const a: State = {
    r: null,
    holder: null,
    sig: null,
    mode: null,
    from: null,
    src: null,
    offset: null,
    t0: 0,
    dur: 0,
    kind: 'tween',
    widenLast: false,
    minLeft: null,
    gl: null,
    ax: null,
    dgl: 0,
    dax: 0,
    opOff: null,
    drawnGl: null,
    drawnAx: null,
    drawnOps: null,
    foldUntil: 0,
    pin: null
  }

  // The holder's live rect last frame: a source riding a fold's picture carries the glass when the list scrolls.
  let lastT: GlassRect | null = null
  const extendFold = (until: number): void => {
    if (!reducedMotion()) {
      a.foldUntil = Math.max(a.foldUntil, until)
    }
  }
  const liveOf = (h: GlassHolder): GlassRect | null => {
    const live = targetRect(content, h)
    if (live || !a.pin || a.pin.key !== h.key) {
      return live
    }
    const followed = a.pin.follow(a.pin.base)
    if (!followed) {
      a.pin = null
    }
    return followed
  }

  const paint = (
    r: GlassRect | null,
    gl: number | null,
    ax: number | null,
    moving: boolean,
    cross: boolean,
    off: OpOffset | null,
    rest: number
  ): Ops | null => {
    if (!r) {
      view.glass.dataset.mode = 'none'
      view.arc.dataset.mode = 'none'
      return null
    }
    const mode = r.glass >= r.arc ? 'row' : 'arc'
    view.glass.dataset.mode = mode
    view.arc.dataset.mode = mode
    for (const el of [view.glass, view.arc]) {
      const st = el.style
      st.transform = `translate(${r.left.toFixed(2)}px, ${r.top.toFixed(2)}px)`
      st.width = `${r.width.toFixed(2)}px`
      st.height = `${r.height.toFixed(2)}px`
      st.borderRadius = `${r.radius.toFixed(2)}px`
    }
    const k = Math.min(1, Math.max(0, r.arc))
    const gLeft = gl ?? r.left
    const gWidth = Math.max(0, r.left + r.width - gLeft)
    const g = view.glassInner
    g.style.left = `${(gLeft - r.left).toFixed(2)}px`
    g.style.width = `${gWidth.toFixed(2)}px`
    view.arcInner.style.left = `${((ax ?? r.left) - r.left).toFixed(2)}px`
    // The glass thins out with what is left of its row, so a clipped row never leaves a hairline behind.
    const shown =
      (moving
        ? Math.min(1, Math.max(0, (r.height - 3) / 21))
        : Math.min(1, Math.max(0, r.height / 24))) * Math.min(1, gWidth / 24)
    let gOp = Math.min(1, Math.max(0, 1 - k / 0.85)) * shown
    const base = Math.min(1, Math.max(0, (k - 0.3) / 0.7))
    // A mode change (row to marker or back) cross-fades as the sub-agent hand-over does: whatever the glass loses,
    // the marker gains, so a row clipped away early by its fold never leaves the selection unseen. The marker is a
    // fixed small light in its lane, so lighting it early never draws a stretched bar.
    let aOp = moving || cross ? Math.max(base, 1 - gOp) : base
    if (off) {
      if (off.init) {
        off.g = off.init.g - gOp
        off.a = off.init.a - aOp
        off.init = null
      }
      gOp = Math.min(1, Math.max(0, gOp + off.g * rest))
      aOp = Math.min(1, Math.max(0, aOp + off.a * rest))
    }
    g.style.opacity = gOp.toFixed(3)
    view.arcInner.style.opacity = aOp.toFixed(3)
    return { g: gOp, a: aOp }
  }

  const frame = (now: number): boolean => {
    const resolved = resolveHolder(content, context())
    const holder = resolved?.holder ?? null
    const t = resolved ? targetRect(content, resolved.holder, resolved.element) : null
    if (!t || !holder) {
      a.r = lastT = null
      a.holder = null
      a.drawnGl = a.drawnAx = null
      a.drawnOps = null
      a.sig = null
      a.mode = null
      a.from = null
      paint(null, null, null, false, false, null, 0)
      return now < a.foldUntil
    }
    const sig = `${holder.key}|${holder.mode}`
    if (a.sig !== sig) {
      const folding = now < a.foldUntil
      const prevHolder = a.holder
      const live = prevHolder ? liveOf(prevHolder) : null
      a.r = carried(a.r, live, lastT, a.pin?.base)
      a.src = prevHolder && live && a.r ? prevHolder : null
      a.offset = a.src && live && a.r ? diffRect(a.r, live) : null
      const prevGl = a.drawnGl
      const prevAx = a.drawnAx
      const wasMoving = !!a.from
      const prevOps = a.drawnOps
      a.gl = null
      a.ax = null
      if (a.r && !reducedMotion()) {
        const modeChange = a.mode !== holder.mode
        const near = Math.abs(a.r.top - t.top) <= 64
        a.kind = modeChange ? (holder.mode === 'arc' ? 'fold' : 'unfold') : 'tween'
        const isSub = (h: GlassHolder | null): boolean => h?.mode === 'row' && h.kind === 'agent'
        if (modeChange && (isSub(prevHolder) || isSub(holder))) {
          const subRect = isSub(holder) ? t : live
          const arcRect = isSub(holder) ? live : t
          if (subRect && arcRect) {
            a.gl = subRect.left
            a.ax = arcRect.left
          }
        }
        // A row-to-row glide never sweeps over a connector: between a full row and a sub-agent row it goes in two
        // legs (narrow, then move; or move, then widen); between two full rows with sub-agents in the way it lands.
        const rowToRow = !modeChange && holder.mode === 'row'
        const indentChange = rowToRow && Math.abs(a.r.left - t.left) > 1
        if (indentChange) {
          a.kind = 'step'
          a.widenLast = t.left < a.r.left
        }
        const sweeps =
          rowToRow && !indentChange && !isSub(holder) && crossesSubRows(content, a.r, t)
        a.minLeft = rowToRow && !indentChange && isSub(holder) ? Math.min(a.r.left, t.left) : null
        a.dur =
          sweeps || (indentChange && !near && !folding)
            ? 0
            : modeChange
              ? travelMs(FOLD_MS, a.r.top - t.top, a.kind)
              : folding
                ? travelMs(FOLD_MS / GLIDE, a.r.top - t.top, a.kind, GLIDE)
                : indentChange
                  ? travelMs(240 / GLIDE, a.r.top - t.top, 'step', GLIDE)
                  : near
                    ? 180 / GLIDE
                    : 0
        a.from = a.dur ? { ...a.r } : null
        a.ride = a.from && a.kind === 'unfold' ? diffRect(a.from, t) : null
        a.t0 = now
        if (!a.dur) {
          for (const el of [view.glass, view.arc]) {
            el.animate?.(
              [
                { opacity: 0, scale: '0.985' },
                { opacity: 1, scale: '1' }
              ],
              { duration: 140, easing: 'ease-out' }
            )
          }
        }
      } else {
        a.from = null
      }
      a.opOff = a.from && wasMoving && prevOps ? { init: prevOps, g: 0, a: 0 } : null
      a.dgl = a.from && wasMoving && prevGl !== null ? prevGl - (a.gl ?? a.r!.left) : 0
      a.dax = a.from && wasMoving && prevAx !== null ? prevAx - (a.ax ?? a.r!.left) : 0
      a.sig = sig
      a.mode = holder.mode
    }
    a.holder = { ...holder }
    let r = t
    let gl: number | null = null
    let ax: number | null = null
    let rest = 0
    const opOff = a.from ? a.opOff : null
    if (a.from) {
      const p = Math.min(1, (now - a.t0) / a.dur)
      const m =
        a.kind === 'fold'
          ? smooth(Math.min(0.3, (0.3 * FOLD_MS) / a.dur), 1, p)
          : a.kind === 'unfold'
            ? smooth(0, 0.6, p)
            : ease(p)
      const live = a.src ? liveOf(a.src) : null
      // A source gone mid-trip (a fold's picture removed) leaves the start where it last was, not where it began.
      const base = (a.from = live && a.offset ? addRect(live, a.offset, 1 - ease(p)) : a.from)
      const from = a.ride ? addRect(t, a.ride, 1) : base
      r = lerpRect(from, t, m)
      if (a.kind === 'step') {
        const mv = a.widenLast ? smooth(0, 0.55, p) : smooth(0.45, 1, p)
        const mh = a.widenLast ? smooth(0.55, 1, p) : smooth(0, 0.45, p)
        r = lerpRect(from, t, mv)
        const right = lerp(from.left + from.width, t.left + t.width, mv)
        r.left = lerp(from.left, t.left, mh)
        r.width = right - r.left
      }
      if (a.minLeft !== null && r.left < a.minLeft) {
        r = { ...r, width: r.width - (a.minLeft - r.left), left: a.minLeft }
      }
      rest = 1 - ease(p)
      gl = (a.gl ?? r.left) + a.dgl * rest
      ax = (a.ax ?? r.left) + a.dax * rest
      if (p >= 1) {
        a.from = null
      }
    }
    a.r = r
    lastT = t
    a.drawnGl = gl ?? r.left
    a.drawnAx = ax ?? r.left
    const cross = !!a.from && (a.kind === 'fold' || a.kind === 'unfold')
    a.drawnOps = paint(r, gl, ax, gl !== null && a.gl !== null, cross, opOff, rest)
    return !!a.from || now < a.foldUntil
  }

  return {
    frame,
    noteFold: (now) => extendFold(now + FOLD_MS + 40),
    holder: () => a.holder,
    follow: (fn) => {
      a.pin = a.holder && a.r ? { key: a.holder.key, base: { ...a.r }, follow: fn } : null
      extendFold(performance.now() + FOLD_MS + 40)
    }
  }
}
