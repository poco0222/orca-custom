import type { CSSProperties, JSX, RefObject } from 'react'
import { cn } from '@/lib/class-names'
import {
  INTRO_FLOATING_ARROW_SIZE,
  INTRO_FLOATING_PANEL_BORDER_WIDTH,
  type IntroFloatingPanelPlacement
} from './intro-floating-position'

const ARROW_WIDTH = INTRO_FLOATING_ARROW_SIZE.width
const ARROW_HEIGHT = INTRO_FLOATING_ARROW_SIZE.height

// Rotation pivots on SVG center; shift horizontal arrows by half the width/height difference to keep them flush.
const PLACEMENT_TRANSFORM = {
  top: 'rotate(0deg)',
  bottom: 'rotate(180deg)',
  left: `translateX(${(ARROW_WIDTH - ARROW_HEIGHT) / 2}px) rotate(-90deg)`,
  right: `translateX(${(ARROW_HEIGHT - ARROW_WIDTH) / 2}px) rotate(90deg)`
} satisfies Record<IntroFloatingPanelPlacement, string>

export function IntroFloatingArrow({
  arrowRef,
  placement,
  style,
  className
}: {
  arrowRef: RefObject<SVGSVGElement | null>
  placement: IntroFloatingPanelPlacement
  style: CSSProperties
  /** Fill and stroke for surfaces other than the default panel. */
  className?: string
}): JSX.Element {
  return (
    <svg
      ref={arrowRef}
      aria-hidden="true"
      width={ARROW_WIDTH}
      height={ARROW_HEIGHT}
      viewBox={`0 0 ${ARROW_WIDTH} ${ARROW_HEIGHT}`}
      className={cn(
        'absolute block overflow-visible fill-(--notice-surface) stroke-(--notice-border)',
        className
      )}
      style={{ ...style, transform: PLACEMENT_TRANSFORM[placement] }}
    >
      {/* An open path strokes no base seam; match the panel border width for a continuous outline. */}
      <path
        d={`M0,0 L${ARROW_WIDTH / 2},${ARROW_HEIGHT} L${ARROW_WIDTH},0`}
        strokeWidth={INTRO_FLOATING_PANEL_BORDER_WIDTH}
      />
    </svg>
  )
}
