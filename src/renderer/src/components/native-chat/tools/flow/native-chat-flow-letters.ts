import type { FlowGroup, FlowPart } from './native-chat-flow-line'

export const MELT_MS = 240
const BLUR_PX = 3.6
const DRIFT_PX = 6
export const GLIDE_MS = 560

/** When the wave gets here, and how long a letter then takes. */
export type Moment = { at: number; melt: number }
type Mark = { el: HTMLElement; dx: number; in: Moment; out: Moment; was: string }
export type Glide = { at: number; to: number; for: number }
export type DrawnPart = FlowPart & {
  marks: Mark[]
  /** Where it was first drawn; `x` is where it is headed. */
  origin: number
  glides: Glide[]
}

const LONG_AGO: Moment = { at: -Infinity, melt: MELT_MS }
const NEVER: Moment = { at: Infinity, melt: MELT_MS }

const clamp = (v: number): number => Math.max(0, Math.min(1, v))
const smooth = (v: number): number => v * v * (3 - 2 * v)
const settle = (v: number): number => 1 - (1 - v) ** 3

export const placeAt = (part: DrawnPart, t: number): number =>
  part.glides.reduce(
    (x, glide) => x + (glide.to - x) * settle(clamp((t - glide.at) / glide.for)),
    part.origin
  )

/** A part the row itself still shows. */
export const undrawn = (part: FlowPart): DrawnPart => ({
  ...part,
  marks: [],
  origin: part.x,
  glides: []
})

/** The letters' elements, used over and over while words keep changing: putting elements in or taking them
 *  out makes the browser restyle the whole page, which costs a frame. */
export class FlowLetters {
  private readonly spare: Record<FlowGroup, HTMLElement[]> = { words: [], side: [] }

  constructor(private readonly layer: HTMLElement) {}

  /** A part that stays is drawn as one piece, and only taken apart to come or go. */
  draw(part: DrawnPart, apart: boolean): void {
    if (part.marks.length && !(apart && part.marks.length < part.letters.length)) {
      return
    }
    this.free(part, part.marks)
    const letters = apart ? part.letters : [{ text: part.text, dx: 0 }]
    part.marks = letters.map(({ text, dx }) => {
      const el = this.spare[part.group].pop() ?? this.add(part.group)
      // Painted by CSS from the attribute: not text to find, copy or announce.
      el.dataset.letter = text
      Object.assign(el.style, part.look)
      return { el, dx, in: LONG_AGO, out: NEVER, was: '' }
    })
  }

  free(part: DrawnPart, marks: readonly Mark[]): void {
    for (const { el } of marks) {
      el.dataset.letter = ''
      el.style.opacity = '0'
      this.spare[part.group].push(el)
    }
  }

  clear(): void {
    this.spare.words = []
    this.spare.side = []
    for (const group of this.layer.children) {
      group.replaceChildren()
    }
  }

  private add(group: FlowGroup): HTMLElement {
    const el = document.createElement('i')
    this.layer.querySelector(`[data-flow-wave-group="${group}"]`)?.append(el)
    return el
  }
}

/** The old letter loosens a touch before the new one gathers: never both sharp, never both gone. */
export function drawMark(part: DrawnPart, mark: Mark, x: number, t: number): void {
  const since = (t - mark.in.at) / mark.in.melt
  const come = smooth(clamp((since - 0.04) / 0.9))
  const go = smooth(clamp((t - mark.out.at) / (mark.out.melt * 0.92)))
  const drift = DRIFT_PX * (go - 1 + settle(clamp(since / 1.8)))
  const blur = BLUR_PX * Math.min(1, 1 - come + go)
  const opacity = (come * (1 - go) * Number(part.look.opacity)).toFixed(3)
  // Never 'none': going to and from it would lay the row out again.
  const filter = `blur(${blur < 0.05 ? 0 : blur.toFixed(1)}px)`
  const transform = `translateX(${(x + mark.dx + (Math.abs(drift) < 0.02 ? 0 : drift)).toFixed(2)}px)`
  const key = `${opacity} ${filter} ${transform}`
  if (key !== mark.was) {
    mark.was = key
    Object.assign(mark.el.style, { opacity, filter, transform })
  }
}
