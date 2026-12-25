// Ported from thinking-orbs 0.3.2 by Jakub Antalik, MIT: resources/licenses/thinking-orbs/LICENSE
import {
  frac,
  hash,
  ORB_CENTER,
  ORB_RADIUS_SCALE,
  ORB_SIZE,
  orbFrame,
  orbProjection,
  sphereDirection,
  type OrbDot,
  type OrbFrame,
  type OrbPoint,
  type OrbProjection
} from './thinking-orb-canvas'

const TAU = Math.PI * 2

/** The faint sphere some orbs move over. */
function ghostSphere(count: number, radius: number, project: OrbProjection): OrbDot[] {
  return Array.from({ length: count }, (_, i) => {
    const [dx, dy, dz] = sphereDirection(i, count)
    const [x, y, z] = project(dx * radius, dy * radius, dz * radius)
    const depth = (z / radius + 1) / 2
    return { x, y, z, r: 0.8 * ORB_RADIUS_SCALE, white: 0.78, a: 0.1 + 0.22 * depth }
  })
}

const ORBITS = Array.from({ length: 3 }, (_, orbit) => {
  const h1 = hash(orbit, 1.7)
  const h2 = hash(orbit, 5.2)
  const h3 = hash(orbit, 8.9)
  const phi = Math.acos(2 * h2 - 1)
  const nx = Math.sin(phi) * Math.cos(h1 * TAU)
  const ny = Math.cos(phi)
  const nz = Math.sin(phi) * Math.sin(h1 * TAU)
  const length = Math.max(1e-6, Math.hypot(ny, nx))
  const [ux, uy] = [-ny / length, nx / length]
  return {
    radius: (ORB_SIZE / 2) * 0.82 * (0.45 + 0.52 * h1),
    speed: (0.25 + 0.55 * h3) * (h3 > 0.5 ? 1 : -1),
    phase: h2 * 6,
    u: [ux, uy, 0],
    v: [-nz * uy, nz * ux, nx * uy - ny * ux]
  }
})

/** Working: particles on tilted orbits. */
export function orbitsFrame(t: number): OrbFrame {
  const project = orbProjection(t * 0.12, 0.3, 1)
  const dots: OrbDot[] = []
  for (const { radius, speed, phase, u, v } of ORBITS) {
    const at = (angle: number): OrbPoint => {
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
      return project(
        (u[0]! * cos + v[0]! * sin) * radius,
        (u[1]! * cos + v[1]! * sin) * radius,
        (u[2]! * cos + v[2]! * sin) * radius
      )
    }
    for (let i = 0; i < 10; i++) {
      const [x, y, z] = at((i / 10) * TAU)
      const depth = (z / radius + 1) / 2
      dots.push({
        x,
        y,
        z,
        r: 2.16 * ORB_RADIUS_SCALE,
        white: 0.72,
        a: 0.5 * (0.4 + 0.6 * depth)
      })
    }
    for (let i = 0; i < 3; i++) {
      const [x, y, z] = at(t * speed + (i / 3) * TAU + phase)
      const depth = (z / radius + 1) / 2
      dots.push({
        x,
        y,
        z,
        r: (2.88 + 3.84 * depth) * ORB_RADIUS_SCALE,
        white: 0.3 - 0.22 * depth
      })
    }
  }
  return orbFrame(dots)
}

/** Weaving: three strands plait around the sphere. */
export function braidFrame(t: number): OrbFrame {
  const radius = (ORB_SIZE / 2) * 0.76
  const project = orbProjection(t * 0.4, 0.3, 1)
  const dots = ghostSphere(17, radius, project)
  for (let strand = 0; strand < 3; strand++) {
    const phase = (strand / 3) * TAU
    for (let i = 0; i < 6; i++) {
      const u = (frac(i / 6 + t * 0.045) * 2 - 1) * 0.96
      const angle = u * Math.PI * 3 + phase
      const weave = 1 + 0.075 * Math.sin(u * Math.PI * 6 + phase * 2 + t * 0.8)
      const across = Math.sqrt(Math.max(0, 1 - u * u)) * radius * weave
      const [x, y, z] = project(
        Math.cos(angle) * across,
        u * radius * weave,
        Math.sin(angle) * across
      )
      const depth = (z / radius + 1) / 2
      dots.push({
        x,
        y,
        z,
        r: (1.632 + 2.448 * depth) * ORB_RADIUS_SCALE,
        white: 0.55 - 0.45 * depth,
        a: Math.min(1, (1 - Math.abs(u)) / 0.1) * (0.45 + 0.55 * depth)
      })
    }
  }
  return orbFrame(dots)
}

type Band = {
  lanes: number
  segments: number
  ghosts: number
  radius: number
  depth: number
  wobble: number
  /** Seen from the front, so the wobble moves the ring's radius. */
  faceOn: boolean
}
const CAMERA_TILT = 0.3

function bandFrame(t: number, band: Band): OrbFrame {
  const radius = (ORB_SIZE / 2) * 0.78
  const project = orbProjection(0, CAMERA_TILT, 1)
  const dots = ghostSphere(band.ghosts, radius, project)
  const tilt = band.faceOn ? -CAMERA_TILT : 0.55
  const [cosTilt, sinTilt] = [Math.cos(tilt), Math.sin(tilt)]
  const ringRadius = band.faceOn ? radius / (1 + 0.85 * 0.23 * band.wobble) : radius
  const middle = (band.lanes - 1) / 2
  for (let lane = 0; lane < band.lanes; lane++) {
    const laneOffset = (lane - middle) * 0.075
    const edge = Math.abs(lane - middle) / Math.max(1, middle)
    for (let i = 0; i < band.segments; i++) {
      const angle = (i / band.segments) * TAU
      const wobble =
        (0.16 * Math.sin(angle * 3 - t * 1.7 + lane * 0.22) +
          0.07 * Math.sin(angle * 5 + t * 1.1)) *
        band.wobble
      const offset = band.faceOn ? laneOffset : laneOffset + wobble
      const x = Math.cos(angle)
      const y = cosTilt * Math.sin(angle) - sinTilt * offset
      const z = sinTilt * Math.sin(angle) + cosTilt * offset
      const reach = (ringRadius * (band.faceOn ? 1 + wobble : 1)) / Math.hypot(x, y, z)
      const [px, py, pz] = project(x * reach, y * reach, z * reach)
      const depth = (pz / radius + 1) / 2
      dots.push({
        x: px,
        y: py,
        z: pz,
        r: (band.radius + band.depth * depth) * (1 - 0.25 * edge) * ORB_RADIUS_SCALE,
        white: 0.52 - 0.44 * depth + 0.18 * edge,
        a: 0.4 + 0.6 * depth
      })
    }
  }
  return orbFrame(dots)
}

const SASH: Band = {
  lanes: 10,
  segments: 20,
  ghosts: 8,
  radius: 1.1803,
  depth: 1.8241,
  wobble: 1,
  faceOn: false
}
const RING: Band = {
  lanes: 8,
  segments: 15,
  ghosts: 0,
  radius: 1.7842,
  depth: 2.7574,
  wobble: 0.565,
  faceOn: true
}

/** Composing: an undulating sash of several bands. */
export const ribbonFrame = (t: number): OrbFrame => bandFrame(t, SASH)
/** Breathing: a ring that slowly changes shape. */
export const ringFrame = (t: number): OrbFrame => bandFrame(t, RING)

type Flat = [x: number, y: number]
type Outline = (part: number) => Flat

function along(corners: readonly Flat[]): Outline {
  const sides = corners.map((corner, i) => {
    const next = corners[(i + 1) % corners.length]!
    return Math.hypot(next[0] - corner[0], next[1] - corner[1])
  })
  const total = sides.reduce((sum, side) => sum + side, 0)
  return (part) => {
    let left = part * total
    let i = 0
    while (left > sides[i]! && i < corners.length - 1) {
      left -= sides[i]!
      i++
    }
    const [a, b] = [corners[i]!, corners[(i + 1) % corners.length]!]
    const f = sides[i] ? Math.min(1, left / sides[i]!) : 0
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
  }
}

const OUTLINES: readonly Outline[] = [
  (part) => {
    const angle = -Math.PI / 2 + part * TAU
    return [Math.cos(angle) * 0.24, Math.sin(angle) * 0.24]
  },
  along([
    [0, -0.26],
    [0.24, 0.16],
    [-0.24, 0.16]
  ]),
  along([
    [0, -0.2],
    [0.2, -0.2],
    [0.2, 0.2],
    [-0.2, 0.2],
    [-0.2, -0.2]
  ])
]
const HOLD_SECONDS = 1.4
const CHANGE_SECONDS = 0.9
const OUTLINE_SECONDS = HOLD_SECONDS + CHANGE_SECONDS
const OUTLINE_STEPS = 160
const OUTLINE_DOTS = 18
const SPREAD = 1.45

/** Shaping: a dotted outline goes from circle to triangle to square. */
export function outlineFrame(t: number): OrbFrame {
  const time = t % (OUTLINE_SECONDS * OUTLINES.length)
  const shape = Math.floor(time / OUTLINE_SECONDS)
  const local = time - shape * OUTLINE_SECONDS
  const change = Math.max(0, (local - HOLD_SECONDS) / CHANGE_SECONDS)
  const mix = change * change * (3 - 2 * change)
  const [from, to] = [OUTLINES[shape]!, OUTLINES[(shape + 1) % OUTLINES.length]!]
  const outline = along(
    Array.from({ length: OUTLINE_STEPS }, (_, i): Flat => {
      const [a, b] = [from(i / OUTLINE_STEPS), to(i / OUTLINE_STEPS)]
      return [(a[0] + (b[0] - a[0]) * mix) * SPREAD, (a[1] + (b[1] - a[1]) * mix) * SPREAD]
    })
  )
  const pulse = (1 + 0.02 * Math.sin(local * 3.1)) * ORB_SIZE
  return orbFrame(
    Array.from({ length: OUTLINE_DOTS }, (_, i) => {
      const [x, y] = outline(i / OUTLINE_DOTS)
      return {
        x: ORB_CENTER + x * pulse,
        y: ORB_CENTER + y * pulse,
        z: 0,
        r: Math.max(0.35, 0.021231 * 1.35 * SPREAD * ORB_SIZE),
        white: 0.1
      }
    }),
    [],
    0.25
  )
}
