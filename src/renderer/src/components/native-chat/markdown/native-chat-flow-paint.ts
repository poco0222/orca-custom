// One frame loop and one set of highlights for every reply being written in the window. CSS
// highlights are document-wide, so replies in split panes share them instead of replacing them.

/** Must match the ::highlight() rules in native-chat-flow-reveal.css; level 0 is transparent. */
const HIGHLIGHT_NAME = 'native-chat-flow-'
export const FLOW_LEVELS = 16

/** Animation frames stop in a hidden window; its text is then shown without them. */
const STALLED_FRAMES_MS = 500

export type NativeChatFlowPainter = {
  /** Moves on by one frame and returns whether it needs another. */
  step: (now: number, elapsed: number) => boolean
  paint: (now: number, add: (level: number, range: AbstractRange) => void) => void
  /** Frames have stopped: show everything. */
  finish: () => void
}

const painters = new Set<NativeChatFlowPainter>()
const awake = new Set<NativeChatFlowPainter>()
let levels: Highlight[] | undefined
let frame: number | undefined
let watchdog: ReturnType<typeof setTimeout> | undefined
let steppedAt: number | undefined

export function supportsNativeChatFlow(): boolean {
  return (
    typeof Highlight === 'function' &&
    typeof StaticRange === 'function' &&
    typeof CSS !== 'undefined' &&
    'highlights' in CSS
  )
}

const seconds = (): number => performance.now() / 1000

function paintAll(now: number): void {
  levels ??= Array.from({ length: FLOW_LEVELS }, (_, level) => {
    const highlight = new Highlight()
    CSS.highlights.set(`${HIGHLIGHT_NAME}${level}`, highlight)
    return highlight
  })
  const drawn = levels
  drawn.forEach((highlight) => highlight.clear())
  painters.forEach((painter) => painter.paint(now, (level, range) => drawn[level]!.add(range)))
}

function schedule(): void {
  if (awake.size === 0) {
    clearTimeout(watchdog)
    watchdog = undefined
    steppedAt = undefined
    return
  }
  frame ??= requestAnimationFrame(onFrame)
  watchdog ??= setTimeout(() => {
    watchdog = undefined
    if (steppedAt === undefined || performance.now() - steppedAt * 1000 >= STALLED_FRAMES_MS) {
      awake.forEach((painter) => painter.finish())
      awake.clear()
      paintAll(seconds())
    }
    schedule()
  }, STALLED_FRAMES_MS)
}

function onFrame(): void {
  frame = undefined
  const now = seconds()
  const elapsed = steppedAt === undefined ? 1 / 60 : now - steppedAt
  steppedAt = now
  for (const painter of awake) {
    if (!painter.step(now, elapsed)) {
      awake.delete(painter)
    }
  }
  paintAll(now)
  schedule()
}

/** Paints this reply's new state before the browser does, then keeps stepping it. */
export function wakeNativeChatFlow(painter: NativeChatFlowPainter): void {
  painters.add(painter)
  awake.add(painter)
  paintAll(seconds())
  schedule()
}

export function releaseNativeChatFlow(painter: NativeChatFlowPainter): void {
  if (!painters.delete(painter)) {
    return
  }
  awake.delete(painter)
  if (painters.size > 0) {
    paintAll(seconds())
  } else {
    levels?.forEach((_, level) => CSS.highlights.delete(`${HIGHLIGHT_NAME}${level}`))
    levels = undefined
  }
  schedule()
}
