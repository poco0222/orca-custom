// Two dots, the person and the agent, circling each other. Every position comes from two numbers that
// only ever change smoothly: the angle, which keeps running, and the spread, 0 waiting to 1 working.

export type NativeChatCompanionMotion = 'wait' | 'work'

/** Four per dot: the dot, then its three fading echoes. */
export const COMPANION_BEADS = 8
const ECHOES = COMPANION_BEADS / 2
const TAU = Math.PI * 2
const TURN_SECONDS = { wait: 5.2, work: 2 }
/** Seconds from one motion to the other. */
export const COMPANION_BRIDGE_SECONDS = 1.05

type BeadFrame = { transform: string; opacity: string }

function mix(from: number, to: number, spread: number): number {
  return from + (to - from) * spread
}

export function companionTurnRate(motion: NativeChatCompanionMotion): number {
  return TAU / TURN_SECONDS[motion]
}

function beadFrame(x: number, y: number, scale: number, opacity: number): BeadFrame {
  return {
    transform: `translate(${x.toFixed(4)}px, ${y.toFixed(4)}px) scale(${scale.toFixed(4)})`,
    opacity: opacity.toFixed(4)
  }
}

export function companionBeadAt(bead: number, angle: number, spread: number): BeadFrame {
  const echo = bead % ECHOES
  const turn = angle + (bead < ECHOES ? 0 : Math.PI) - echo * 0.24
  const x = mix(2.7, 5.5, spread) * Math.cos(turn)
  const y = mix(2.7, 2.5, spread) * Math.sin(turn)
  const tilt = -0.5 * spread
  const near = spread * Math.sin(turn)
  return beadFrame(
    x * Math.cos(tilt) - y * Math.sin(tilt),
    x * Math.sin(tilt) + y * Math.cos(tilt),
    (mix(0.82, 0.86, spread) + 0.16 * near) * (1 - echo * 0.17),
    echo ? spread * (0.42 - echo * 0.1) : 0.86 + 0.14 * near
  )
}

/** Reduced motion tells the two apart by how they stand. */
export function companionBeadAtRest(bead: number, motion: NativeChatCompanionMotion): BeadFrame {
  const side = bead < ECHOES ? 1 : -1
  const isDot = bead % ECHOES === 0
  return motion === 'work'
    ? beadFrame(side * 4.6, side * -2.5, 0.92, isDot ? 1 : 0)
    : beadFrame(side * 3, 0, 0.8, isDot ? 0.8 : 0)
}

export type CompanionPose = {
  angle: number
  rate: number
  acceleration: number
  spread: number
  spreadRate: number
}

export function steadyCompanionPose(motion: NativeChatCompanionMotion): CompanionPose {
  return {
    angle: 0,
    rate: companionTurnRate(motion),
    acceleration: 0,
    spread: motion === 'work' ? 1 : 0,
    spreadRate: 0
  }
}

// Cubic Hermite over u in 0..1: starts at the value and slope it is handed, ends level.
function ease(u: number, from: number, slope: number, to: number): number {
  return (
    (2 * u ** 3 - 3 * u ** 2 + 1) * from +
    (u ** 3 - 2 * u ** 2 + u) * slope +
    (3 * u ** 2 - 2 * u ** 3) * to
  )
}
function easeSlope(u: number, from: number, slope: number, to: number): number {
  return (6 * u ** 2 - 6 * u) * from + (3 * u ** 2 - 4 * u + 1) * slope + (6 * u - 6 * u ** 2) * to
}
function easeIntegral(u: number, from: number, slope: number, to: number): number {
  return (
    (u ** 4 / 2 - u ** 3 + u) * from +
    (u ** 4 / 4 - (2 * u ** 3) / 3 + u ** 2 / 2) * slope +
    (u ** 3 - u ** 4 / 2) * to
  )
}

/** Where a change to `motion`, begun from `from`, stands `seconds` later. */
export function companionPoseAfter(
  from: CompanionPose,
  motion: NativeChatCompanionMotion,
  seconds: number
): CompanionPose {
  const T = COMPANION_BRIDGE_SECONDS
  const u = Math.min(1, Math.max(0, seconds / T))
  const rate = companionTurnRate(motion)
  const spread = motion === 'work' ? 1 : 0
  const pull = from.acceleration * T
  const spreadPull = from.spreadRate * T
  return {
    angle:
      from.angle + T * easeIntegral(u, from.rate, pull, rate) + rate * Math.max(0, seconds - T),
    rate: ease(u, from.rate, pull, rate),
    acceleration: easeSlope(u, from.rate, pull, rate) / T,
    spread: ease(u, from.spread, spreadPull, spread),
    spreadRate: easeSlope(u, from.spread, spreadPull, spread) / T
  }
}
