import {
  COMPANION_BEADS,
  COMPANION_BRIDGE_SECONDS,
  companionBeadAt,
  companionBeadAtRest,
  companionPoseAfter,
  companionTurnRate,
  steadyCompanionPose,
  type CompanionPose,
  type NativeChatCompanionMotion
} from './native-chat-companion-path'

const TAU = Math.PI * 2
const LOOP_STEPS = 120
// Kept running past the change, so a busy main thread never leaves the dots stopped on its last frame.
const SPARE_SECONDS = 2

type Run = { animation: Animation; start: number }

/** Draws the dots with compositor animations: an endless loop, or the way from one motion to the other. */
export class NativeChatCompanionOrbit {
  private readonly beads: HTMLElement[]
  private runs: Run[] = []
  private timer: number | undefined
  private motion: NativeChatCompanionMotion = 'wait'
  /** The pose the current motion set out from, and when. */
  private from: CompanionPose = steadyCompanionPose('wait')
  private since = -COMPANION_BRIDGE_SECONDS
  /** Document time where this orbit's own clock reads 0; the clock stops while held. */
  private offset = 0
  private heldAt: number | null = 0
  private still = false

  constructor(private readonly node: HTMLElement) {
    this.beads = Array.from({ length: COMPANION_BEADS }, () => document.createElement('i'))
    // The dots draw over their echoes.
    node.replaceChildren(...this.beads.toReversed())
  }

  /** Draws `motion` from its start: nothing was on screen to go on from. */
  begin(motion: NativeChatCompanionMotion): void {
    this.motion = motion
    this.node.dataset.motion = motion
    this.from = steadyCompanionPose(motion)
    this.since = this.time() - COMPANION_BRIDGE_SECONDS
    this.draw()
  }

  change(motion: NativeChatCompanionMotion): void {
    if (motion === this.motion) {
      return
    }
    const now = this.time()
    this.from = this.poseAt(now)
    this.since = now
    this.motion = motion
    this.node.dataset.motion = motion
    this.draw()
  }

  setStill(still: boolean): void {
    if (still !== this.still) {
      this.still = still
      this.draw()
    }
  }

  /** Out of sight the dots stop, and go on from the same place once back. */
  setHeld(held: boolean): void {
    if (held === (this.heldAt !== null)) {
      return
    }
    if (held) {
      this.heldAt = this.time()
      window.clearTimeout(this.timer)
      for (const { animation } of this.runs) {
        animation.pause()
      }
      return
    }
    this.offset = this.documentTime() - (this.heldAt ?? 0)
    this.heldAt = null
    if (this.runs.length === 0) {
      this.draw()
      return
    }
    for (const run of this.runs) {
      run.animation.startTime = (this.offset + run.start) * 1000
    }
    this.loopOnceSettled()
  }

  end(): void {
    window.clearTimeout(this.timer)
    this.cancelRuns()
  }

  private documentTime(): number {
    return Number(document.timeline?.currentTime ?? 0) / 1000
  }

  private time(): number {
    return this.heldAt ?? this.documentTime() - this.offset
  }

  private poseAt(time: number): CompanionPose {
    return companionPoseAfter(this.from, this.motion, time - this.since)
  }

  private cancelRuns(): void {
    for (const { animation } of this.runs) {
      animation.cancel()
    }
    this.runs = []
  }

  private draw(): void {
    window.clearTimeout(this.timer)
    if (this.still || typeof this.node.animate !== 'function') {
      this.cancelRuns()
      this.beads.forEach((bead, index) => {
        Object.assign(bead.style, companionBeadAtRest(index, this.motion))
      })
      return
    }
    // Held before it was ever seen: it draws once it is.
    if (this.heldAt !== null && this.runs.length === 0) {
      return
    }
    const now = this.time()
    if (now - this.since >= COMPANION_BRIDGE_SECONDS) {
      this.loop(now)
      return
    }
    const seconds = COMPANION_BRIDGE_SECONDS + SPARE_SECONDS
    const steps = Math.round(seconds * 60)
    const poses = Array.from({ length: steps + 1 }, (_, step) =>
      this.poseAt(now + (step / steps) * seconds)
    )
    this.play(
      now,
      (bead) => poses.map(({ angle, spread }) => companionBeadAt(bead, angle, spread)),
      { duration: seconds * 1000, fill: 'forwards' }
    )
    this.loopOnceSettled()
  }

  private loop(now: number): void {
    const { angle, spread } = this.poseAt(now)
    const rate = companionTurnRate(this.motion)
    const turned = ((angle % TAU) + TAU) % TAU
    this.play(
      now - turned / rate,
      (bead) =>
        Array.from({ length: LOOP_STEPS + 1 }, (_, step) =>
          companionBeadAt(bead, (step / LOOP_STEPS) * TAU, spread)
        ),
      { duration: (TAU / rate) * 1000, iterations: Infinity }
    )
  }

  private loopOnceSettled(): void {
    window.clearTimeout(this.timer)
    const run = this.runs[0]?.animation
    if (!run || this.heldAt !== null || run.effect?.getTiming().iterations === Infinity) {
      return
    }
    const left = this.since + COMPANION_BRIDGE_SECONDS - this.time()
    if (left <= 0) {
      this.loop(this.time())
      return
    }
    this.timer = window.setTimeout(() => this.loopOnceSettled(), left * 1000 + 50)
  }

  private play(
    start: number,
    frames: (bead: number) => Keyframe[],
    timing: KeyframeAnimationOptions
  ): void {
    const replaced = this.runs
    this.runs = this.beads.map((bead, index) => {
      const animation = bead.animate(frames(index), { easing: 'linear', ...timing })
      if (this.heldAt === null) {
        animation.startTime = (this.offset + start) * 1000
      } else {
        animation.pause()
        animation.currentTime = (this.heldAt - start) * 1000
      }
      return { animation, start }
    })
    // Old and new agree on this instant, so the swap can't be seen.
    for (const { animation } of replaced) {
      animation.cancel()
    }
  }
}
