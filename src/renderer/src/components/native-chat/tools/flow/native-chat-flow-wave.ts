import { flowFront, FlowPace, type FlowFront } from './native-chat-flow-front'
import { matchFlowLines, readFlowLine, type FlowPart } from './native-chat-flow-line'
import {
  drawMark,
  FlowLetters,
  GLIDE_MS,
  MELT_MS,
  placeAt,
  undrawn,
  type DrawnPart,
  type Glide,
  type Moment
} from './native-chat-flow-letters'
import { flowIsStill } from './native-chat-flow-stillness'

/** What stays closes up once the letters in its way have mostly gone, this far into their melting. */
const CLOSE = 0.35
/** Rapid changes share a pass this often; one that has not set off yet takes the newest words instead. */
const PASS_MS = 120
/** A pass this close behind another, in meltings, takes over its place. */
const ABSORB = 0.8

type Shift = Omit<Glide, 'to'> & { by: number }

/** Carries a row's words into its next ones, letter by letter, as a soft wave passes from left to right.
 *  The row's own text changes at once and stays whole; this draws over it only while something moves. */
export class NativeChatFlowWave {
  private line: DrawnPart[] = []
  private leaving: DrawnPart[] = []
  private front: FlowFront | null = null
  private readonly pace = new FlowPace()
  private readonly letters: FlowLetters
  private asides = new Map<HTMLElement, number>()
  private rowWidth = 0
  private frame = 0
  private until = 0
  /** Cut off elsewhere now: what was drawn no longer stands where it did. */
  private readonly resized = new ResizeObserver(() => {
    if (this.row.clientWidth !== this.rowWidth) {
      this.finish()
    }
  })

  constructor(
    private readonly row: HTMLElement,
    layer: HTMLElement
  ) {
    this.letters = new FlowLetters(layer)
  }

  /** The words as last said, for a row that takes this one's place. */
  get said(): readonly FlowPart[] {
    return this.line
  }

  /** Takes the row's words as they are, without moving anything. */
  rest(): void {
    this.finish()
    this.line = readFlowLine(this.row).map(undrawn)
    this.asides = this.readAsides()
    this.placeLight()
  }

  /** Flows from the last words (or another row's) to what the row says now. */
  flow(from?: readonly FlowPart[]): void {
    const now = performance.now()
    const width = this.row.clientWidth
    if (from) {
      this.line = from.map(undrawn)
    } else if (width !== this.rowWidth && this.rowWidth) {
      this.finish()
    }
    this.rowWidth = width
    const next = readFlowLine(this.row)
    if (flowIsStill() || document.hidden) {
      this.rest()
      return
    }
    this.change(next, now)
    this.draw(performance.now())
    this.schedule()
  }

  /** Called as each pass of light sets off, so its size never changes on the way. */
  sizeLight(): void {
    const words = this.line.filter((part) => part.group === 'words')
    const start = Math.min(...words.map((part) => part.x))
    const end = Math.max(...words.map((part) => part.x + part.width))
    if (words.length) {
      this.row.style.setProperty('--flow-words', `${(end - start).toFixed(1)}px`)
    }
  }

  dispose(): void {
    this.finish()
    this.row.style.removeProperty('--flow-words')
  }

  /** Tells the light how far into the row each text starts. */
  private placeLight(): void {
    const left = this.row.getBoundingClientRect().left
    const texts = [...this.row.querySelectorAll<HTMLElement>('[data-flow-words="words"]')]
    const starts = texts.map((text) => `${(text.getBoundingClientRect().left - left).toFixed(2)}px`)
    for (const [i, text] of texts.entries()) {
      text.style.setProperty('--flow-from', starts[i])
    }
  }

  private readAsides(): Map<HTMLElement, number> {
    const asides = this.row.querySelectorAll<HTMLElement>('[data-flow-aside]')
    return new Map([...asides].map((el) => [el, el.offsetLeft]))
  }

  private change(next: FlowPart[], now: number): void {
    const { kept, carried } = matchFlowLines(this.line, next)
    const stays = new Set(kept.values())
    const gone = this.line.filter((part) => !stays.has(part))
    const fresh = new Map(
      next.filter((part) => !kept.has(part)).map((part) => [part, undrawn(part)])
    )
    const spans = [...gone, ...fresh.values()].map((part) => [part.x, part.x + part.width] as const)
    const front = spans.length ? this.setOff(now, spans) : null
    const reach = (x: number): Moment => ({
      at: front ? front.reach(x) : now,
      melt: MELT_MS * (front?.pace ?? 1)
    })
    if (front) {
      this.takeOver(now, reach)
    }
    // Everything is read before anything is drawn, so the row is laid out only once.
    this.moveAsides(now, reach)
    this.placeLight()

    this.clearGone(now)
    for (const part of fresh.values()) {
      this.letters.draw(part, true)
      for (const mark of part.marks) {
        mark.in = reach(part.x + mark.dx)
      }
    }
    for (const part of gone) {
      this.letters.draw(part, true)
      // Letters that would only come as they go are never seen.
      const unseen = part.marks.filter((mark) => mark.in.at >= reach(part.x + mark.dx).at)
      this.letters.free(part, unseen)
      part.marks = part.marks.filter((mark) => !unseen.includes(mark))
      for (const mark of part.marks) {
        mark.out = reach(part.x + mark.dx)
      }
    }
    this.travel(next, kept, fresh, carried, now, reach)
    this.leaving.push(...gone)
    this.line = next.map((part) => kept.get(part) ?? fresh.get(part) ?? undrawn(part))
    for (const part of this.line) {
      this.letters.draw(part, false)
    }
    this.until = this.lastMoment(now)
  }

  private clearGone(now: number): void {
    this.leaving = this.leaving.filter((part) => {
      const over = part.marks.every((mark) => now >= mark.out.at + mark.out.melt)
      if (over) {
        this.letters.free(part, part.marks)
      }
      return !over
    })
  }

  private setOff(now: number, spans: readonly (readonly [number, number])[]): FlowFront {
    const waiting = this.front && this.front.at > now ? this.front.at : null
    const at = waiting ?? Math.max(now, (this.front?.at ?? -Infinity) + PASS_MS)
    this.front = flowFront(at, this.pace.next(now), spans)
    return this.front
  }

  /** Where a newer pass overtakes an earlier one, or is close behind it, only the newer one is seen. */
  private takeOver(now: number, reach: (x: number) => Moment): void {
    for (const part of [...this.line, ...this.leaving]) {
      for (const mark of part.marks) {
        const newer = reach(part.x + mark.dx)
        for (const way of ['in', 'out'] as const) {
          const { at } = mark[way]
          if (at > now && at < Infinity && newer.at < at + newer.melt * ABSORB) {
            mark[way] = newer
          }
        }
      }
    }
  }

  /** What stays goes together: at once when making room, behind the wave when closing up. A part that comes or
   *  goes keeps its distance to the one before it, so none run into each other. */
  private travel(
    next: FlowPart[],
    kept: Map<FlowPart, DrawnPart>,
    fresh: Map<FlowPart, DrawnPart>,
    carried: number,
    now: number,
    reach: (x: number) => Moment
  ): void {
    const pace = Math.max(0.5, this.front?.pace ?? 1)
    const start = (x: number, by: number): Shift => {
      const { at, melt } = reach(x)
      return { by, at: by > 0 ? now : at + melt * CLOSE, for: GLIDE_MS * pace }
    }
    const shifts = new Map<DrawnPart, Shift>()
    let last = start(0, 0)
    const wasLine = this.line.map((part) => ({ part, x: part.x }))
    for (const part of next) {
      const old = kept.get(part)
      if (part.group === 'side' && last.by !== carried) {
        last = start(part.x, carried)
      }
      if (old) {
        const by = part.x - old.x
        if (Math.abs(by - last.by) > 0.5) {
          last = start(part.x, by)
        }
        shifts.set(old, last)
        if (Math.abs(by) > 0.05) {
          old.glides.push({ ...last, to: part.x })
        }
        old.x = part.x
        old.width = part.width
      } else if (Math.abs(last.by) > 0.5) {
        const drawn = fresh.get(part)
        if (drawn) {
          drawn.origin = part.x - last.by
          drawn.glides.push({ ...last, to: part.x })
        }
      }
    }
    last = start(0, 0)
    for (const { part, x } of wasLine) {
      const shift = shifts.get(part)
      if (shift) {
        last = shift
      } else if (Math.abs(last.by) > 0.5 && (part.group === 'words' || carried)) {
        part.x = x + last.by
        part.glides.push({ ...last, to: part.x })
      }
    }
  }

  /** Counts, times and the finished mark are real elements beside the words: they fade in and slide, unhidden. */
  private moveAsides(now: number, reach: (x: number) => Moment): void {
    const before = this.asides
    this.asides = this.readAsides()
    for (const [el, x] of this.asides) {
      const was = before.get(el)
      if (was === undefined) {
        el.animate(
          { opacity: [0, 1] },
          { duration: MELT_MS, delay: Math.max(0, reach(x).at - now), fill: 'backwards' }
        )
      } else if (Math.abs(was - x) > 0.5) {
        const drawn = new DOMMatrixReadOnly(getComputedStyle(el).transform).m41
        const delay = x > was ? 0 : Math.max(0, reach(x).at + MELT_MS * CLOSE - now)
        el.animate(
          { transform: [`translateX(${was + drawn - x}px)`, 'none'] },
          { duration: GLIDE_MS, delay, fill: 'backwards', easing: 'cubic-bezier(0.33, 1, 0.68, 1)' }
        )
      }
    }
  }

  private lastMoment(now: number): number {
    let end = now
    for (const part of [...this.line, ...this.leaving]) {
      for (const mark of part.marks) {
        const { in: come, out: go } = mark
        end = Math.max(end, go.at < Infinity ? go.at + go.melt : 0, come.at + come.melt * 1.8)
      }
      end = Math.max(end, ...part.glides.map((glide) => glide.at + glide.for))
    }
    return end
  }

  private readonly tick = (): void => {
    this.frame = 0
    const t = performance.now()
    if (t >= this.until || flowIsStill()) {
      this.finish()
      return
    }
    this.draw(t)
    this.schedule()
  }

  private schedule(): void {
    if (this.row.dataset.flowWave === undefined) {
      this.row.dataset.flowWave = ''
      this.resized.observe(this.row)
    }
    this.frame ||= requestAnimationFrame(this.tick)
  }

  /** Back to the row's own text, whole. */
  private finish(): void {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.resized.disconnect()
    this.leaving = []
    this.line = this.line.map(undrawn)
    delete this.row.dataset.flowWave
    this.letters.clear()
  }

  private draw(t: number): void {
    for (const part of [...this.line, ...this.leaving]) {
      const x = placeAt(part, t)
      for (const mark of part.marks) {
        drawMark(part, mark, x, t)
      }
    }
  }
}
