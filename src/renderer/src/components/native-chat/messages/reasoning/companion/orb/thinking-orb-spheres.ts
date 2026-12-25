// Ported from thinking-orbs 0.3.2 by Jakub Antalik, MIT: resources/licenses/thinking-orbs/LICENSE
import {
  frac,
  hash,
  ORB_RADIUS_SCALE,
  ORB_SIZE,
  orbFrame,
  orbProjection,
  sphereDirection,
  type OrbDot,
  type OrbFrame,
  type OrbLine,
  type OrbPoint
} from './thinking-orb-canvas'

const TAU = Math.PI * 2
const RADIUS = (ORB_SIZE / 2) * 0.82

/** Every dot of a sphere of `rings` latitudes, up to `density` dots on the widest. */
function eachSphereDot(
  rings: number,
  density: number,
  visit: (point: OrbPoint, longitude: number, ring: number) => void
): void {
  for (let ring = 0; ring <= rings; ring++) {
    const latitude = -Math.PI / 2 + (ring / rings) * Math.PI
    const across = Math.cos(latitude)
    const count = Math.max(1, Math.round(Math.abs(across) * density))
    for (let i = 0; i < count; i++) {
      const longitude = (i / count) * TAU
      visit(
        [across * Math.cos(longitude), Math.sin(latitude), across * Math.sin(longitude)],
        longitude,
        ring
      )
    }
  }
}

/** Searching: a scan line sweeps a dotted globe. */
export function globeFrame(t: number): OrbFrame {
  const project = orbProjection(t * 0.5, 0.4 + 0.06 * Math.sin(t * 0.35), RADIUS)
  const scan = t * (0.5 + 1.2 * 4.335)
  const dots: OrbDot[] = []
  eachSphereDot(6, 14, ([x, y, z], longitude) => {
    const [px, py, pz] = project(x, y, z)
    const depth = (pz + 1) / 2
    const from = longitude + t * 0.5 - scan
    const away = Math.atan2(Math.sin(from), Math.cos(from))
    const boost = Math.exp(-(away * away) / 0.18) * Math.max(0, pz)
    dots.push({
      x: px,
      y: py,
      z: pz,
      r: (1.05 + 2.975 * depth + boost) * ORB_RADIUS_SCALE,
      white: 0.62 - 0.54 * depth,
      a: 0.45 + 0.55 * Math.min(1, boost)
    })
  })
  return orbFrame(dots)
}

const MOVES = Array.from({ length: 14 }, (_, i) => {
  const from = -1 + 0.5 * Math.min(3, Math.floor(hash(i, 5.9) * 4))
  return {
    axis: Math.min(2, Math.floor(hash(i, 2.3) * 3)),
    from,
    to: from + 0.5,
    angle: ((hash(i, 7.7) < 0.5 ? 1 : -1) * Math.PI) / 2
  }
})
const MOVE_SECONDS = 0.42
// Each is made, then taken back.
const MOVE_SLOTS = 2 * MOVES.length
const MOVES_SECONDS = MOVE_SLOTS * MOVE_SECONDS

/** How far each move is made, and which one is being made: all of them in turn, then all of them back. */
function movesAt(t: number): { amounts: number[]; active: number } {
  const time = t % (MOVES_SECONDS + 1.2)
  if (time >= MOVES_SECONDS) {
    return { amounts: MOVES.map(() => 0), active: -1 }
  }
  const slot = Math.floor(time / MOVE_SECONDS)
  const part = (time - slot * MOVE_SECONDS) / MOVE_SECONDS
  const eased = 1 - (1 - Math.min(1, part / 0.7)) ** 3
  const forward = slot < MOVES.length
  const active = forward ? slot : MOVE_SLOTS - 1 - slot
  return {
    amounts: MOVES.map((_, i) => (i < active ? 1 : i > active ? 0 : forward ? eased : 1 - eased)),
    active
  }
}

function moved(
  point: OrbPoint,
  { amounts, active }: ReturnType<typeof movesAt>
): { point: OrbPoint; turning: boolean } {
  let [x, y, z] = point
  let turning = false
  MOVES.forEach((move, i) => {
    const along = move.axis === 0 ? x : move.axis === 1 ? y : z
    if (amounts[i]! <= 0 || along < move.from || along >= move.to) {
      return
    }
    turning ||= i === active
    const cos = Math.cos(move.angle * amounts[i]!)
    const sin = Math.sin(move.angle * amounts[i]!)
    if (move.axis === 0) {
      ;[y, z] = [y * cos - z * sin, y * sin + z * cos]
    } else if (move.axis === 1) {
      ;[x, z] = [x * cos + z * sin, -x * sin + z * cos]
    } else {
      ;[x, y] = [x * cos - y * sin, x * sin + y * cos]
    }
  })
  return { point: [x, y, z], turning }
}

/** Solving: the sphere's bands scramble, then click back into place. */
export function rubikFrame(t: number): OrbFrame {
  const project = orbProjection(t * 0.55, 0.35 + 0.1 * Math.sin(t * 0.9), RADIUS)
  const moves = movesAt(t)
  const dots: OrbDot[] = []
  eachSphereDot(4, 12, (start) => {
    const { point, turning } = moved(start, moves)
    const [px, py, pz] = project(...point)
    const depth = (pz + 1) / 2
    dots.push({
      x: px,
      y: py,
      z: pz,
      r: (1.14 + 3.23 * depth + (turning ? 0.57 : 0)) * ORB_RADIUS_SCALE,
      white: 0.62 - 0.54 * depth - (turning ? 0.14 : 0)
    })
  })
  return orbFrame(dots)
}

/** Listening: a waveform rolls through the rings. */
export function waveFrame(t: number): OrbFrame {
  const radius = (ORB_SIZE / 2) * 0.874
  const project = orbProjection(t * 0.18, 0.38, 1)
  const dots: OrbDot[] = []
  eachSphereDot(5, 13, ([x, y, z], _, ring) => {
    const wave = 0.62 * Math.sin(t * 2.1 - ring * 0.52) + 0.38 * Math.sin(t * 1.27 + ring * 0.83)
    const reach = radius * (0.88 + 0.105 * wave)
    const [px, py, pz] = project(x * reach, y * reach, z * reach)
    const depth = (pz / radius + 1) / 2
    const crest = Math.max(0, wave)
    dots.push({
      x: px,
      y: py,
      z: pz,
      r: (0.96 + 2.72 * depth) * (1 + 0.4 * crest) * ORB_RADIUS_SCALE,
      white: 0.66 - 0.56 * depth - 0.1 * crest
    })
  })
  return orbFrame(dots)
}

/** Value noise. */
function noise(x: number, y: number): number {
  const [xi, yi] = [Math.floor(x), Math.floor(y)]
  const [dx, dy] = [x - xi, y - yi]
  const fx = dx * dx * (3 - 2 * dx)
  const fy = dy * dy * (3 - 2 * dy)
  const a = hash(xi, yi)
  const b = hash(xi + 1, yi)
  const c = hash(xi, yi + 1)
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + hash(xi + 1, yi + 1)) * fx * fy
}

const NODES = 8
const NODE_RADIUS = 2.128
const NODE_DEPTH = 2.736
const REACH = 0.72

function webNodes(t: number): OrbPoint[] {
  return Array.from({ length: NODES }, (_, i) => {
    const [dx, dy, dz] = sphereDirection(i, NODES)
    const x = dx + 0.6 * (noise(i * 0.31 + 9, t * 0.24) - 0.5)
    const y = dy + 0.6 * (noise(i * 0.53 + 27, t * 0.21) - 0.5)
    const z = dz + 0.6 * (noise(i * 0.77 + 55, t * 0.27) - 0.5)
    const length = Math.hypot(x, y, z)
    return [x / length, y / length, z / length]
  })
}

/** Connecting: a constellation wires itself, with a signal passing along it. */
export function webFrame(t: number): OrbFrame {
  const project = orbProjection(t * 0.12, 0.32, (ORB_SIZE / 2) * 0.8)
  const nodes = webNodes(t)
  const drawn = nodes.map((node) => project(...node))
  const lines: OrbLine[] = []
  for (let i = 0; i < NODES; i++) {
    for (let j = i + 1; j < NODES; j++) {
      const [a, b] = [nodes[i]!, nodes[j]!]
      const distance = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
      if (distance < REACH) {
        const [x1, y1, z1] = drawn[i]!
        const [x2, y2, z2] = drawn[j]!
        const depth = ((z1 + z2) / 2 + 1) / 2
        lines.push({
          x1,
          y1,
          x2,
          y2,
          w: Math.max(0.6, 0.8 * ORB_RADIUS_SCALE),
          white: 0.42,
          a: (1 - distance / REACH) * (0.3 + 0.55 * depth)
        })
      }
    }
  }
  const dots = drawn.map(([x, y, z], i): OrbDot => {
    const depth = (z + 1) / 2
    const pulse = 1 + 0.25 * Math.sin(t * 1.4 + i * 2.7)
    return {
      x,
      y,
      z,
      r: (NODE_RADIUS + NODE_DEPTH * depth) * pulse * ORB_RADIUS_SCALE,
      white: 0.55 - 0.45 * depth
    }
  })
  const leg = Math.floor(t * 0.55)
  const from = nodes[Math.floor(hash(leg, 1.7) * NODES)]!
  const to = nodes[Math.floor(hash(leg, 4.2) * NODES)]!
  if (from !== to) {
    const f = frac(t * 0.55)
    const between = (axis: 0 | 1 | 2): number => from[axis] + (to[axis] - from[axis]) * f
    const [x, y, z]: OrbPoint = [between(0), between(1), between(2)]
    const length = Math.max(1e-6, Math.hypot(x, y, z))
    const [px, py, pz] = project(x / length, y / length, z / length)
    const depth = (pz + 1) / 2
    dots.push({
      x: px,
      y: py,
      z: pz,
      r: (NODE_RADIUS * 1.5 + NODE_DEPTH * depth) * ORB_RADIUS_SCALE,
      white: 0.05,
      a: 0.5 + 0.5 * depth
    })
  }
  return orbFrame(dots, lines)
}
