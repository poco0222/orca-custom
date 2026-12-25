type Point = { x: number; y: number }

const BOX_PX = 16
const STIFFNESS = 13
/** Farther than this the dots fade in at the new place instead of flying past what is being read. */
const FARTHEST_WALK_PX = 320
const FADE_IN_MS = 320

/** Critically damped: keeps up, never overshoots, and takes a new goal midway without a jolt. */
class Spring {
  at = 0
  private rate = 0

  set(at: number): void {
    this.at = at
    this.rate = 0
  }

  step(goal: number, seconds: number): boolean {
    const gap = this.at - goal
    const carry = (this.rate + STIFFNESS * gap) * seconds
    const decay = Math.exp(-STIFFNESS * seconds)
    this.at = goal + (gap + carry) * decay
    this.rate = (this.rate - STIFFNESS * carry) * decay
    if (Math.abs(this.at - goal) < 0.05 && Math.abs(this.rate) < 1) {
      this.set(goal)
      return false
    }
    return true
  }
}

/** Keeps the dots on a slot of the transcript, in the transcript's own coordinates, so scrolling costs nothing. */
export class NativeChatCompanionWalk {
  private slot: Element | null = null
  private goal: Point = { x: 0, y: 0 }
  private scrollTop = 0
  private width = 0
  private readonly x = new Spring()
  private readonly y = new Spring()
  private frame: number | undefined
  private before: number | undefined
  private entrance: Animation | null = null
  /** No walking: reduced motion. */
  still = false
  private away = false

  constructor(
    private readonly node: HTMLElement,
    /** Unmoved, at the scrolled content's top and the column's own left edge. */
    private readonly origin: HTMLElement,
    private readonly scroller: HTMLElement
  ) {}

  /** To a slot, or, with the same one, to wherever layout has put it since. */
  to(slot: Element): void {
    const last = { goal: this.goal, scrollTop: this.scrollTop, width: this.width }
    const sameSlot = slot === this.slot
    const inView = this.aim(slot)
    if (!inView) {
      return
    }
    const moved = this.goal.y - last.goal.y
    const scrolled = this.scrollTop - last.scrollTop
    const held = this.still || this.away || this.width !== last.width

    // The scroll took the change up, so on screen the slot stood still and the dots must too.
    if (!held && sameSlot && scrolled !== 0 && Math.abs(moved - scrolled) < 2) {
      this.x.set(this.goal.x)
      this.y.at += moved
      this.draw()
      this.wake()
      return
    }
    const near =
      Math.abs(this.goal.y - this.y.at) <=
      Math.min(FARTHEST_WALK_PX, this.scroller.clientHeight / 2)
    // Their own slot may slip below the fold before the scroll catches up; they go along with it.
    if (!held && near && inView(this.y.at) && (sameSlot || inView(this.goal.y))) {
      // Along the text only: a slot that moves sideways moved with the whole column.
      if (sameSlot) {
        this.x.set(this.goal.x)
      }
      this.wake()
      return
    }
    // Only another slot is an arrival; a reply that grows would fade its dots in line after line.
    const arrives = !held && !sameSlot && inView(this.goal.y)
    this.settle()
    if (arrives) {
      this.enter()
    }
  }

  /** At a slot at once: fading in, or simply there, as when the transcript itself has just been drawn. */
  place(slot: Element, fadesIn: boolean): void {
    const inView = this.aim(slot)
    if (!inView) {
      return
    }
    this.settle()
    if (fadesIn && !this.still && !this.away && inView(this.goal.y)) {
      this.enter()
    }
  }

  /** While nobody sees them the dots keep to their slot without any motion of their own. */
  setAway(away: boolean): void {
    this.away = away
    if (away) {
      this.settle()
    }
  }

  stop(): void {
    this.entrance?.cancel()
    this.entrance = null
    if (this.frame !== undefined) {
      cancelAnimationFrame(this.frame)
      this.frame = undefined
    }
    this.before = undefined
  }

  /** Measures the slot as the new goal; tells what is in view, or null while the slot has no box. */
  private aim(slot: Element): ((y: number) => boolean) | null {
    const from = this.origin.getBoundingClientRect()
    const box = slot.getBoundingClientRect()
    if (box.width === 0) {
      return null
    }
    const view = this.scroller.getBoundingClientRect()
    this.slot = slot
    this.goal = {
      x: box.left + box.width / 2 - from.left,
      y: box.top + box.height / 2 - from.top
    }
    this.scrollTop = this.scroller.scrollTop
    this.width = view.width
    const top = view.top - from.top
    return (y) => y > top && y < top + view.height
  }

  private settle(): void {
    this.stop()
    this.x.set(this.goal.x)
    this.y.set(this.goal.y)
    this.draw()
  }

  private enter(): void {
    this.entrance =
      this.node.animate?.({ opacity: [0, 1] }, { duration: FADE_IN_MS, easing: 'ease-out' }) ?? null
  }

  private wake(): void {
    this.frame ??= requestAnimationFrame(this.tick)
  }

  private readonly tick = (now: number): void => {
    this.frame = undefined
    const seconds = (now - (this.before ?? now - 1000 / 60)) / 1000
    this.before = now
    // Back from a hidden window or a long stall: be there, don't replay the way.
    if (this.still || seconds > 0.4) {
      this.x.set(this.goal.x)
      this.y.set(this.goal.y)
    }
    const movingX = this.x.step(this.goal.x, seconds)
    const movingY = this.y.step(this.goal.y, seconds)
    this.draw()
    if (movingX || movingY) {
      this.wake()
    } else {
      this.before = undefined
    }
  }

  private draw(): void {
    const half = BOX_PX / 2
    this.node.style.translate = `${(this.x.at - half).toFixed(2)}px ${(this.y.at - half).toFixed(2)}px`
  }
}
