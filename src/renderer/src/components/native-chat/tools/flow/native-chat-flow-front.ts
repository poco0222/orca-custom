/** The wave takes about LONGEST over a full row, and over a short change still enough to be seen passing. */
const LONGEST_MS = 600
const REACH_PX = 215
/** A stretch that stays the same is crossed as if it were this short. */
const STILL_PX = 40

/** One pass of the wave: when it reaches each place in the row. */
export type FlowFront = { at: number; pace: number; reach: (x: number) => number }

export function flowFront(
  at: number,
  pace: number,
  spans: readonly (readonly [number, number])[]
): FlowFront {
  const track: { from: number; to: number; before: number }[] = []
  let far = 0
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = track.at(-1)
    if (last && from <= last.to) {
      far += Math.max(0, to - last.to)
      last.to = Math.max(last.to, to)
    } else {
      const before = far + (last ? Math.min(from - last.to, STILL_PX) : 0)
      track.push({ from, to, before })
      far = before + to - from
    }
  }
  const sweep = LONGEST_MS * pace * (1 - Math.exp(-far / REACH_PX))
  const reach = (x: number): number => {
    const stretch = track.findLast(({ from }) => from <= x)
    if (!stretch) {
      return at
    }
    const beyond = stretch === track.at(-1) ? Infinity : STILL_PX
    const u =
      stretch.before +
      Math.min(x, stretch.to) -
      stretch.from +
      Math.max(0, Math.min(x - stretch.to, beyond))
    // Past what it set out for, a newer and longer line is met at the same pace.
    const over = Math.max(0, u - far) * (sweep / Math.max(far, REACH_PX))
    return at + sweep * (1 - (1 - Math.min(1, u / (far || 1))) ** 0.8) + over
  }
  return { at, pace, reach }
}

/** Changes at least this far apart each get the full, unhurried wave. */
const UNHURRIED_MS = 700
const QUICKEST = 0.28

/** The closer a change follows the last one, the quicker its pass, so the row's end keeps up. */
export class FlowPace {
  private changedAt = Number.NEGATIVE_INFINITY

  next(now: number): number {
    const gap = Math.min(1, (now - this.changedAt) / UNHURRIED_MS)
    this.changedAt = now
    return Math.max(QUICKEST, gap ** 1.15)
  }
}
