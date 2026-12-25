// Writes a reply out character by character over text that is already laid out. Hidden text is
// drawn transparent and each character fades in where it stands, so what is on screen never
// moves, and copying, selecting and Find work on ordinary text.

import { createNativeChatRevealFront } from '../../../../../shared/native-chat/transcript/row-content/native-chat-text-reveal-front'
import {
  FLOW_LEVELS,
  releaseNativeChatFlow,
  wakeNativeChatFlow,
  type NativeChatFlowPainter
} from './native-chat-flow-paint'
import {
  flowRunAt,
  hiddenNativeChatFlowText,
  NO_FLOW_UNITS,
  readNativeChatFlowUnits
} from './native-chat-flow-units'
import './native-chat-flow-reveal.css'

const FADE_S = 0.28
/** After a pause this long the rest is simply shown: the window was hidden or the thread was busy. */
const MAX_PAUSE_S = 0.4
/** Read by native-chat-flow-reveal.css: `held` waits for the front, `shown` fades in. */
const MARK = 'data-flow-mark'
/** On elements with text still to show or fading, which carry its color for the highlights. */
const INK = 'data-flow-ink'
const INK_COLOR = '--flow-ink'
/** Characters before the front that find its place again after Markdown changes above it. */
const CONTEXT_LENGTH = 24

export type NativeChatFlowReveal = {
  /** The reply's DOM changed. `finished`: no more text is coming. `land`: show it all at once. */
  sync: (state: { finished: boolean; land: boolean }) => void
  /** Stops with everything shown, and returns how many units were shown until then, if not all. */
  stop: () => number | undefined
}

/** Where the front stands in `text`, which may have changed before it (a mark that closed). */
function frontIn(text: string, previous: string, shown: number): number {
  const seen = previous.slice(0, shown)
  if (text.startsWith(seen)) {
    return shown
  }
  const context = seen.slice(-CONTEXT_LENGTH)
  const at = context === '' ? -1 : text.lastIndexOf(context, shown)
  return at === -1 ? Math.min(shown, text.length) : at + context.length
}

export function startNativeChatFlowReveal(
  root: HTMLElement,
  /** Units already shown before a remount; without it, all the text there is counts as shown. */
  resumeAt: number | undefined,
  onFinished: () => void
): NativeChatFlowReveal {
  const front = createNativeChatRevealFront()
  let units = NO_FLOW_UNITS
  /** The first top-level node still being written; those before it are done and not read again. */
  let first: Node | null = root.firstChild
  let firstIndex = 0
  let unitsBefore = 0
  let shown = 0
  /** When each of the last shown units appeared; those before them are fully clear. */
  let appeared: number[] = []
  const held = new Map<Element, number>()
  const marked = new Set<Element>()
  let inked = new Map<HTMLElement, string>()
  let finished = false
  let stopped = false

  const revealMarks = (): void => {
    for (const [element, at] of held) {
      if (at < shown || shown >= units.text.length) {
        element.setAttribute(MARK, 'shown')
        held.delete(element)
      }
    }
  }

  const holdMarks = (): void => {
    const waiting = new Map(
      units.marks.filter(({ at }) => at >= shown).map(({ element, at }) => [element, at])
    )
    for (const element of held.keys()) {
      if (!waiting.has(element)) {
        element.setAttribute(MARK, 'shown')
        held.delete(element)
      }
    }
    for (const [element, at] of waiting) {
      if (!marked.has(element)) {
        marked.add(element)
        element.setAttribute(MARK, 'held')
        held.set(element, at)
      } else if (held.has(element)) {
        held.set(element, at)
      }
    }
    revealMarks()
  }

  /** Leaves the top-level nodes whose text is all clear, so a long reply is not read again. */
  const leaveClearBlocks = (): void => {
    const clear = shown - appeared.length
    const index = units.blocks.findLastIndex(({ at }) => at <= clear)
    if (index < 1) {
      return
    }
    const { node, at } = units.blocks[index]!
    first = node
    firstIndex += index
    unitsBefore += at
    shown -= at
    units = { ...NO_FLOW_UNITS, text: units.text.slice(at) }
  }

  /** Gives the elements with unclear text their color, as it is now: code is colored as it grows. */
  const ink = (): void => {
    const next = new Map<HTMLElement, string>()
    const { runs } = units
    for (let index = flowRunAt(runs, shown - appeared.length); index < runs.length; index++) {
      const { node } = runs[index]!
      const element = node instanceof Text ? node.parentElement : null
      if (element && !next.has(element)) {
        next.set(element, getComputedStyle(element).color)
      }
    }
    for (const element of inked.keys()) {
      if (!next.has(element)) {
        element.removeAttribute(INK)
        element.style.removeProperty(INK_COLOR)
      }
    }
    for (const [element, color] of next) {
      if (inked.get(element) !== color) {
        element.setAttribute(INK, '')
        element.style.setProperty(INK_COLOR, color)
      }
    }
    inked = next
  }

  const read = (land: boolean): void => {
    leaveClearBlocks()
    if (first?.parentNode !== root) {
      first = root.childNodes[firstIndex] ?? null
      if (!first) {
        // Shorter than what was already written: start over from what is left.
        first = root.firstChild
        firstIndex = 0
        unitsBefore = 0
        land = true
      }
    }
    const previous = units
    units = readNativeChatFlowUnits(first)
    if (land) {
      shown = units.text.length
      appeared = []
    } else {
      shown = frontIn(units.text, previous.text, shown)
      appeared = appeared.slice(Math.max(0, appeared.length - shown))
    }
    const now = performance.now() / 1000
    const caughtUp = front.receive(hiddenNativeChatFlowText(root, units, shown), now)
    shown += caughtUp
    for (let unit = 0; unit < caughtUp; unit++) {
      appeared.push(now)
    }
    holdMarks()
    ink()
  }

  const finishAll = (): void => {
    shown = units.text.length
    appeared = []
    front.receive(hiddenNativeChatFlowText(root, units, shown), performance.now() / 1000)
    revealMarks()
  }

  const isDone = (): boolean => shown >= units.text.length && appeared.length === 0

  const clearMarks = (): void => {
    for (const element of inked.keys()) {
      element.removeAttribute(INK)
      element.style.removeProperty(INK_COLOR)
    }
    inked.clear()
    marked.forEach((element) => element.removeAttribute(MARK))
    marked.clear()
    held.clear()
  }

  const settle = (): void => {
    if (finished && !stopped) {
      clearMarks()
      onFinished()
    }
  }

  const paintSpan = (from: number, to: number, paint: (range: StaticRange) => void): void => {
    for (let index = flowRunAt(units.runs, from); index < units.runs.length; index++) {
      const { node, start, length } = units.runs[index]!
      if (start >= to) {
        break
      }
      // A node the page has changed since is read again before it is next painted.
      if (node instanceof Text && node.length >= length) {
        paint(
          new StaticRange({
            startContainer: node,
            startOffset: Math.max(0, from - start),
            endContainer: node,
            endOffset: Math.min(length, to - start)
          })
        )
      }
    }
  }

  const painter: NativeChatFlowPainter = {
    step: (now, elapsed) => {
      if (elapsed > MAX_PAUSE_S) {
        finishAll()
      } else {
        const next = front.advance(now, elapsed, finished)
        shown += next.length
        appeared.push(...next)
        const clear = appeared.findIndex((at) => now - at < FADE_S)
        appeared = clear === -1 ? [] : appeared.slice(clear)
        revealMarks()
      }
      if (isDone()) {
        settle()
        return false
      }
      return true
    },
    paint: (now, add) => {
      const levelOf = (at: number): number => {
        const progress = Math.min(1, Math.max(0, (now - at) / FADE_S))
        return Math.min(FLOW_LEVELS, 1 + Math.floor((1 - (1 - progress) ** 2) * FLOW_LEVELS))
      }
      const clear = shown - appeared.length
      for (let from = 0; from < appeared.length;) {
        const level = levelOf(appeared[from]!)
        let to = from + 1
        while (to < appeared.length && levelOf(appeared[to]!) === level) {
          to += 1
        }
        if (level < FLOW_LEVELS) {
          paintSpan(clear + from, clear + to, (range) => add(level, range))
        }
        from = to
      }
      if (shown < units.text.length) {
        paintSpan(shown, units.text.length, (range) => add(0, range))
      }
    },
    finish: () => {
      finishAll()
      settle()
    }
  }

  const wake = (): void => {
    if (isDone()) {
      releaseNativeChatFlow(painter)
      settle()
    } else {
      wakeNativeChatFlow(painter)
    }
  }

  // Code colors, equations and images change the reply between its own renders; this runs before
  // the browser paints them.
  const observer = new MutationObserver(() => {
    read(false)
    wake()
  })
  observer.observe(root, { childList: true, characterData: true, subtree: true })

  units = readNativeChatFlowUnits(first)
  shown = Math.min(resumeAt ?? units.text.length, units.text.length)
  read(false)
  wake()

  return {
    sync: (state) => {
      const changed = observer.takeRecords().length > 0
      if (!changed && !state.land && state.finished === finished) {
        return
      }
      finished = state.finished
      read(state.land)
      wake()
    },
    stop: () => {
      const reached = shown < units.text.length ? unitsBefore + shown : undefined
      stopped = true
      observer.disconnect()
      releaseNativeChatFlow(painter)
      clearMarks()
      return reached
    }
  }
}
