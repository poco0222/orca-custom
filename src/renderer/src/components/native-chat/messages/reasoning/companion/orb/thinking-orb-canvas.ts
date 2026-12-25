// Ported from thinking-orbs 0.3.2 by Jakub Antalik, MIT: resources/licenses/thinking-orbs/LICENSE

export type OrbDot = { x: number; y: number; z: number; r: number; white: number; a?: number }
export type OrbLine = {
  x1: number
  y1: number
  x2: number
  y2: number
  w: number
  white: number
  a: number
}
export type OrbFrame = { dots: OrbDot[]; lines: OrbLine[] }
export type OrbPoint = [x: number, y: number, z: number]

/** The one size drawn: the counts and radii in the frames are the package's own for it. */
export const ORB_SIZE = 20
export const ORB_CENTER = ORB_SIZE / 2
/** What the package's radii are scaled by at this size. */
export const ORB_RADIUS_SCALE = (ORB_SIZE / 300) ** 0.6

export function frac(x: number): number {
  return x - Math.floor(x)
}

export function hash(a: number, b: number): number {
  return frac(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453)
}

/** A direction on the unit sphere, the i-th of n spread evenly. */
export function sphereDirection(i: number, n: number): OrbPoint {
  const y = 1 - (2 * (i + 0.5)) / n
  const radius = Math.sqrt(1 - y * y)
  const angle = i * Math.PI * (3 - Math.sqrt(5))
  return [radius * Math.cos(angle), y, radius * Math.sin(angle)]
}

export type OrbProjection = (x: number, y: number, z: number) => OrbPoint

export function orbProjection(yaw: number, tilt: number, scale: number): OrbProjection {
  const st = Math.sin(tilt)
  const ct = Math.cos(tilt)
  const sy = Math.sin(yaw)
  const cy = Math.cos(yaw)
  return (x, y, z) => {
    const z1 = -x * sy + z * cy
    return [
      ORB_CENTER + (x * cy + z * sy) * scale,
      ORB_CENTER - (y * ct - z1 * st) * scale,
      y * st + z1 * ct
    ]
  }
}

/** Far dots first, without those too faint to see. */
export function orbFrame(dots: OrbDot[], lines: OrbLine[] = [], minRadius = 0.3): OrbFrame {
  const visible = dots.filter((dot) => (dot.a ?? 1) >= 0.02)
  for (const dot of visible) {
    dot.r = Math.max(minRadius, dot.r)
  }
  visible.sort((a, b) => a.z - b.z)
  return { dots: visible, lines: lines.filter((line) => line.a >= 0.02) }
}

function ink(white: number, alpha: number, dark: boolean): string {
  const level = Math.min(1, Math.max(0, white))
  const grey = Math.round((dark ? 1 - level : level) * 255)
  return `rgba(${grey},${grey},${grey},${alpha})`
}

export function paintOrb(
  context: CanvasRenderingContext2D,
  { dots, lines }: OrbFrame,
  dark: boolean
): void {
  context.clearRect(0, 0, ORB_SIZE, ORB_SIZE)
  for (const line of lines) {
    context.strokeStyle = ink(line.white, line.a, dark)
    context.lineWidth = line.w
    context.beginPath()
    context.moveTo(line.x1, line.y1)
    context.lineTo(line.x2, line.y2)
    context.stroke()
  }
  for (const dot of dots) {
    context.fillStyle = ink(dot.white, dot.a ?? 1, dark)
    context.beginPath()
    context.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2)
    context.fill()
  }
}
