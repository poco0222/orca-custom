import type { OrbFrame } from './thinking-orb-canvas'
import { braidFrame, orbitsFrame, outlineFrame, ribbonFrame, ringFrame } from './thinking-orb-paths'
import { globeFrame, rubikFrame, waveFrame, webFrame } from './thinking-orb-spheres'

export type ThinkingOrbState =
  | 'working'
  | 'searching'
  | 'solving'
  | 'listening'
  | 'connecting'
  | 'weaving'
  | 'composing'
  | 'breathing'
  | 'shaping'

/** Each orb and how fast its own time runs. */
export const THINKING_ORBS: Record<
  ThinkingOrbState,
  { frame: (t: number) => OrbFrame; speed: number }
> = {
  working: { frame: orbitsFrame, speed: 3.9 },
  searching: { frame: globeFrame, speed: 2.665 },
  solving: { frame: rubikFrame, speed: 1.95 },
  listening: { frame: waveFrame, speed: 3.998 },
  connecting: { frame: webFrame, speed: 6.63 },
  weaving: { frame: braidFrame, speed: 2.75 },
  composing: { frame: ribbonFrame, speed: 3.12 },
  breathing: { frame: ringFrame, speed: 3.78 },
  shaping: { frame: outlineFrame, speed: 2.08 }
}
