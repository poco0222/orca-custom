import { useLayoutEffect, useRef } from 'react'
import { ORB_SIZE, paintOrb } from './thinking-orb-canvas'
import { THINKING_ORBS, type ThinkingOrbState } from './thinking-orbs'

/** The moment that stands for the whole motion where nothing moves. */
const STILL_SECONDS = 0.6
/** At most 60 frames a second, whatever the display's rate. */
const FRAME_MS = 15

const isDark = (): boolean => document.documentElement.classList.contains('dark')

/** One orb on a 20px canvas, in the theme's own ink. */
export function ThinkingOrb({
  state,
  speed = 1,
  still,
  held
}: {
  state: ThinkingOrbState
  speed?: number
  /** Reduced motion: one frame that never changes. */
  still: boolean
  /** Stands where it is, as while nobody can see it. */
  held: boolean
}): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useLayoutEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) {
      return
    }
    const scale = Math.min(3, window.devicePixelRatio || 1)
    canvas.width = Math.round(ORB_SIZE * scale)
    canvas.height = Math.round(ORB_SIZE * scale)
    context.scale(scale, scale)
    const orb = THINKING_ORBS[state]
    let dark = isDark()
    let painted = 0
    let request = 0
    const paint = (now: number): void => {
      painted = now
      // Every orb runs on the document's clock, so a remounted one goes on where it was.
      paintOrb(context, orb.frame(still ? STILL_SECONDS : (now / 1000) * orb.speed * speed), dark)
    }
    const tick = (now: number): void => {
      request = requestAnimationFrame(tick)
      if (now - painted >= FRAME_MS) {
        paint(now)
      }
    }
    paint(performance.now())
    if (!still && !held) {
      request = requestAnimationFrame(tick)
    }
    const theme = new MutationObserver(() => {
      if (isDark() !== dark) {
        dark = !dark
        paint(painted)
      }
    })
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => {
      cancelAnimationFrame(request)
      theme.disconnect()
    }
  }, [state, speed, still, held])
  return <canvas ref={ref} data-thinking-orb={state} aria-hidden className="block size-5" />
}
