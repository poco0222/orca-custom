import './logo-motion.css'
import { bitmaps, fields, measureOrigin, origins, warmLogo } from './logo-motion-bitmaps'
const warmed = new WeakSet<HTMLImageElement>()

// Brand logo motion for the glass themes, ported from the V10 draft (quiet-1217 web-tree-v10/logo-motion.js).
// Rest: the brand logo is the app's own element, untouched. Only while moving is it covered by two rotating copies:
//   A turns from the current angle to the target, B turns the same way but ends exactly at 0° (the original),
//   and the two cross-fade with plus-lighter, so identical shapes add up to one and nothing flips at the end.
//   Symmetric marks (Codex 6-fold, Gemini 4-fold) look like a plain turn; an irregular mark (Claude) eases into its
//   own upright shape instead of snapping. PNG marks (Gemini) turn only their shape: the colour field stays still
//   under a rotating alpha mask, so the gradient never ends up rotated.
// Motion: hover a running session = slow spin (ramps up); leave = coast to the next symmetric angle; completion =
// one clockwise ease-out turn of the brand's step (~480ms), or, while spinning, one turn on from where it is (never
// added on top). Reduced motion (the OS setting or the app's reduce-effects): none of it runs.
// Hosts are registered by key ('tree:<paneKey>', 'tab:<tabId>'); a host that remounts (virtualized rows, a tab
// that re-renders into another branch) is picked up again on the next frame, one that goes away coasts home unseen.

const LOGO_STEP: Record<string, number> = { codex: 60, claude: 30, antigravity: 90, gemini: 90 }
const SPIN = 60 / 1000 // deg per ms: one turn in 6s
// Sidebar tree logos spin 1.5x (90°/s, a turn in 4s); tab logos keep SPIN.
const spinOf = (key: string): number => (key.startsWith('tree:') ? SPIN * 1.5 : SPIN)
const RAMP = 600
const TURN_MS = 480
const K_REST = 2.4 // ease-out from rest: starts at 2.4x the mean speed, ends at 0
const TURN_ONCE_MS = 2000 // one completion turns a logo once, however many hosts report it

type Layer = { layer: HTMLElement; ink: HTMLElement | null }
type View = { host: HTMLElement; box: HTMLElement; fx: HTMLElement; layers: Layer[] }
type Controller = {
  key: string
  agent: string
  mode: 'rest' | 'spin' | 'settle'
  why?: 'hover' | 'leave' | 'turn'
  phi: number
  v: number
  v0: number
  c: number
  cFrom: number
  off: number
  t0: number
  last?: number
  s?: number
  from: number
  to: number
  dur: number
  k: number
  view: View | null
}

const hosts = new Map<string, HTMLElement>()
const ctl = new Map<string, Controller>()
const turnedAt = new Map<string, number>()

const now = (): number => performance.now()
const hermite = (s: number, k: number): number => k * s + (3 - 2 * k) * s * s + (k - 2) * s * s * s
const dHermite = (s: number, k: number): number => k + 2 * (3 - 2 * k) * s + 3 * (k - 2) * s * s
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export function logoMotionReduced(): boolean {
  return (
    document.documentElement.hasAttribute('data-reduce-effects') ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** The brand step of a logo, or 0 when it does not move (shells, bots, unknown agents). */
export function logoStep(agent: string | null | undefined): number {
  return (agent && LOGO_STEP[agent]) || 0
}

/** The logo element of a host: its own svg or img. */
function markOf(host: HTMLElement): HTMLElement | null {
  return host.querySelector<HTMLElement>('svg, img')
}

function build(host: HTMLElement, c: Controller): View | null {
  const mark = markOf(host)
  const box = mark?.parentElement
  if (!mark || !box) {
    return null
  }
  measureOrigin(c.agent, mark)
  const fx = document.createElement('span')
  fx.setAttribute('data-logo-motion-fx', '')
  // The copies sit exactly over the mark (its box may be wider, or hold a status badge too).
  const mb = mark.getBoundingClientRect()
  const bb = box.getBoundingClientRect()
  fx.style.left = `${(mb.left - bb.left - box.clientLeft).toFixed(2)}px`
  fx.style.top = `${(mb.top - bb.top - box.clientTop).toFixed(2)}px`
  fx.style.width = `${mb.width.toFixed(2)}px`
  fx.style.height = `${mb.height.toFixed(2)}px`
  fx.setAttribute('aria-hidden', 'true')
  const layers: Layer[] = []
  for (let i = 0; i < 2; i++) {
    const layer = document.createElement('span')
    layer.setAttribute('data-logo-motion-layer', '')
    let ink: HTMLElement | null = null
    if (mark instanceof HTMLImageElement) {
      const src = mark.currentSrc || mark.src
      const size = Math.round(mark.getBoundingClientRect().width * devicePixelRatio)
      const bm = bitmaps(src, size) ?? { alpha: src, colour: src }
      layer.style.maskImage = `url("${bm.alpha}")`
      layer.style.setProperty('-webkit-mask-image', `url("${bm.alpha}")`)
      ink = document.createElement('span')
      ink.setAttribute('data-logo-motion-ink', '')
      ink.style.backgroundImage = `url("${bm.colour}")`
      ink.style.filter = getComputedStyle(mark).filter
      ink.dataset.key = `${src}@${size}`
      layer.dataset.ready = bm.alpha === src ? '' : '1'
      layer.append(ink)
    } else {
      const copy = mark.cloneNode(true)
      if (copy instanceof Element) {
        copy.removeAttribute('id')
      }
      layer.append(copy)
    }
    fx.append(layer)
    layers.push({ layer, ink })
  }
  box.append(fx)
  box.setAttribute('data-logo-motion', '')
  return { host, box, fx, layers }
}

function dropView(view: View): void {
  view.fx.remove()
  view.box.removeAttribute('data-logo-motion')
  view.box.style.removeProperty('--logo-motion-orig')
}

function render(c: Controller): void {
  const host = hosts.get(c.key)
  if (c.view && (c.view.host !== host || !c.view.fx.isConnected || !host?.isConnected)) {
    dropView(c.view)
    c.view = null
  }
  if (!host?.isConnected) {
    return
  }
  if (!c.view) {
    c.view = build(host, c)
  }
  if (!c.view) {
    return
  }
  // Landing: the app's own logo fades back in over the last ~90ms (the copy is then within ~2° of upright), summed
  // with plus-lighter, so the copy's resampling never meets the original as a step.
  const back = c.mode === 'settle' ? smooth(0.8, 1, c.s ?? 0) : 0
  c.view.box.style.setProperty('--logo-motion-orig', back.toFixed(4))
  c.view.fx.style.opacity = (1 - back).toFixed(4)
  const origin = origins.get(c.agent) ?? '50% 50%'
  const angles = [c.phi, c.phi - c.off]
  const weights = [1 - c.c, c.c]
  c.view.layers.forEach(({ layer, ink }, i) => {
    layer.style.transformOrigin = origin
    layer.style.transform = `rotate(${angles[i].toFixed(3)}deg)`
    layer.style.opacity = weights[i].toFixed(4)
    if (ink) {
      ink.style.transformOrigin = origin
      ink.style.transform = `rotate(${(-angles[i]).toFixed(3)}deg)`
      const f = fields.get(ink.dataset.key ?? '')
      if (!layer.dataset.ready && f && !(f instanceof Promise)) {
        layer.style.maskImage = `url("${f.alpha}")`
        layer.style.setProperty('-webkit-mask-image', `url("${f.alpha}")`)
        ink.style.backgroundImage = `url("${f.colour}")`
        layer.dataset.ready = '1'
      }
    }
  })
}

function cleanup(c: Controller): void {
  if (c.view) {
    dropView(c.view)
  }
  ctl.delete(c.key)
}

let raf = 0
function loop(): void {
  const t = now()
  raf = 0
  for (const c of Array.from(ctl.values())) {
    const dt = Math.min(64, t - (c.last ?? t))
    c.last = t
    if (c.mode === 'spin') {
      const r = Math.min(1, (t - c.t0) / RAMP)
      c.v = c.v0 + (spinOf(c.key) - c.v0) * smooth(0, 1, r)
      c.phi += c.v * dt
      c.c = c.cFrom * (1 - smooth(0, 1, (t - c.t0) / 160))
      // The row went away (folded, scrolled out of the list) while hovered: let it coast home unseen.
      if (!hosts.get(c.key)?.isConnected && t - c.t0 > 100) {
        settle(c, t, 'leave')
      }
    }
    if (c.mode === 'settle') {
      const s = Math.min(1, (t - c.t0) / c.dur)
      c.s = s
      const p = hermite(s, c.k)
      c.phi = c.from + (c.to - c.from) * p
      c.v = ((c.to - c.from) * dHermite(s, c.k)) / c.dur
      c.off = c.to
      c.c = Math.max(c.cFrom * (1 - s), smooth(0.12, 0.88, p))
      if (s >= 1) {
        cleanup(c)
        continue
      }
    }
    render(c)
  }
  if (ctl.size) {
    raf = requestAnimationFrame(loop)
  }
}
const kick = (): void => {
  if (!raf) {
    raf = requestAnimationFrame(loop)
  }
}

function settle(c: Controller, t: number, why: 'leave' | 'turn'): void {
  const step = logoStep(c.agent)
  const v = Math.max(0, c.v)
  const from = c.phi
  let to: number
  let dur: number
  let k: number
  if (why === 'turn') {
    // From rest: exactly one step. While moving: one step on from where it is, landing on a symmetric angle.
    to = v > 0.001 ? Math.ceil((from + step * 0.5) / step) * step : from + step
    if (to - from < 1) {
      to += step
    }
    dur = TURN_MS
    k = v > 0.001 ? Math.min(3, Math.max(K_REST, (v * dur) / (to - from))) : K_REST
  } else {
    // Leave: coast to the next symmetric angle, slowing all the way when there is time to.
    to = Math.ceil((from + 1) / step) * step
    dur = Math.min(1600, Math.max(260, (1.5 * (to - from)) / Math.max(v, 0.005)))
    k = Math.min(3, (v * dur) / (to - from))
  }
  Object.assign(c, { mode: 'settle', why, from, to, dur, k, t0: t, cFrom: c.c })
}

function get(key: string, agent: string): Controller {
  let c = ctl.get(key)
  if (!c) {
    c = {
      key,
      agent,
      mode: 'rest',
      phi: 0,
      v: 0,
      v0: 0,
      c: 0,
      cFrom: 0,
      off: 0,
      t0: 0,
      from: 0,
      to: 0,
      dur: 0,
      k: 0,
      view: null
    }
    ctl.set(key, c)
  }
  return c
}

/** Register the element a key's logo lives in (the latest mount wins). */
export function setLogoHost(key: string, element: HTMLElement): void {
  hosts.set(key, element)
  // Prewarm once per mark, off the mount's critical path.
  const mark = element.querySelector('img')
  if (mark && !warmed.has(mark)) {
    warmed.add(mark)
    requestIdleCallback(() => mark.isConnected && warmLogo(mark), { timeout: 1500 })
  }
  if (ctl.has(key)) {
    kick()
  }
}

/** Forget a host only if it is still the one registered (a remount may already have replaced it). */
export function releaseLogoHost(key: string, element: HTMLElement): void {
  if (hosts.get(key) === element) {
    hosts.delete(key)
  }
}

/** Hover a running session's row: spin while on, coast home when off. */
export function logoHover(key: string, agent: string | null | undefined, on: boolean): void {
  if (!agent || !logoStep(agent) || logoMotionReduced()) {
    return
  }
  const t = now()
  if (on) {
    const c = get(key, agent)
    if (c.mode === 'spin') {
      return
    }
    if (c.mode === 'settle' && c.why === 'turn') {
      // Finishing: let the completion turn land.
      return
    }
    Object.assign(c, { mode: 'spin', t0: t, v0: c.v, cFrom: c.c, why: 'hover', s: 0 })
    kick()
  } else {
    const c = ctl.get(key)
    if (!c || c.mode !== 'spin') {
      return
    }
    settle(c, t, 'leave')
    kick()
  }
}

/** Completion: one clockwise ease-out turn of the brand's step; while spinning, a single turn on from there. */
export function logoTurn(key: string, agent: string | null | undefined): void {
  if (!agent || !logoStep(agent) || logoMotionReduced()) {
    return
  }
  const t = now()
  const at = turnedAt.get(key)
  if (at !== undefined && t - at < TURN_ONCE_MS) {
    return
  }
  turnedAt.set(key, t)
  const c = get(key, agent)
  if (c.why === 'turn' && c.mode === 'settle') {
    return
  }
  settle(c, t, 'turn')
  kick()
}

/** For checks: where each moving logo is. */
export function logoMotionState(): Omit<Controller, 'view'>[] {
  return Array.from(ctl.values(), ({ view: _view, ...state }) => state)
}
