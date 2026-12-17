import {
  arrow,
  autoUpdate,
  computePosition,
  flip,
  offset,
  shift,
  type Boundary,
  type Placement
} from '@floating-ui/dom'
import type { CSSProperties } from 'react'

export type IntroFloatingPanelPlacement = 'top' | 'right' | 'bottom' | 'left'

export type IntroFloatingPosition = {
  arrowPosition: CSSProperties
  panelPlacement: IntroFloatingPanelPlacement
  panelPosition: CSSProperties
}

const PANEL_GAP = 12
const COLLISION_PADDING = 12
const ARROW_PADDING = 16
const ARROW_WIDTH = 18
const ARROW_HEIGHT = 8

// Park after enough still frames to tolerate dropped animation frames without polling indefinitely.
const MOTION_SETTLE_FRAMES = 12
// Probe eventless movement at 4Hz if IntersectionObserver cannot wake the tracker.
const PARKED_PROBE_MS = 250

const FALLBACK_PLACEMENTS = {
  top: ['bottom', 'right', 'left'],
  right: ['left', 'bottom', 'top'],
  bottom: ['top', 'right', 'left'],
  left: ['right', 'bottom', 'top']
} satisfies Record<IntroFloatingPanelPlacement, IntroFloatingPanelPlacement[]>

export const INTRO_FLOATING_ARROW_SIZE = {
  width: ARROW_WIDTH,
  height: ARROW_HEIGHT
} as const

// Keep arrow placement outside the panel’s matching border so their outlines remain continuous.
export const INTRO_FLOATING_PANEL_BORDER_WIDTH = 1

export async function getIntroFloatingPosition(args: {
  arrowElement: Element
  floatingElement: HTMLElement
  panelHost: HTMLElement | null
  preferredPlacement?: IntroFloatingPanelPlacement
  /** Align the panel with the target's start edge instead of centering it. */
  alignStart?: boolean
  targetElement: Element
}): Promise<IntroFloatingPosition> {
  const initialPlacement = args.preferredPlacement ?? 'right'
  const aligned = (side: IntroFloatingPanelPlacement): Placement =>
    args.alignStart ? `${side}-start` : side
  const boundary = getIntroCollisionBoundary(args.panelHost)
  const result = await computePosition(args.targetElement, args.floatingElement, {
    // Match hosted absolute/floating fixed CSS; apply offsetParent-relative coordinates without subtracting the host again.
    strategy: args.panelHost ? 'absolute' : 'fixed',
    placement: aligned(initialPlacement),
    middleware: [
      offset(PANEL_GAP),
      flip({
        boundary,
        padding: COLLISION_PADDING,
        fallbackPlacements: FALLBACK_PLACEMENTS[initialPlacement].map(aligned)
      }),
      // Allow target overlap when nothing fits so host overflow clipping cannot hide panel buttons.
      shift({ boundary, padding: COLLISION_PADDING, crossAxis: true }),
      arrow({ element: args.arrowElement, padding: ARROW_PADDING })
    ]
  })

  const panelPlacement = getIntroFloatingPanelPlacement(result.placement)
  const panelPosition: CSSProperties = { left: result.x, top: result.y }
  const arrowPosition = getIntroFloatingArrowPosition({
    arrowX: result.middlewareData.arrow?.x,
    arrowY: result.middlewareData.arrow?.y,
    panelPlacement
  })

  return { arrowPosition, panelPlacement, panelPosition }
}

export function watchIntroFloatingPosition(args: {
  arrowElement: Element
  floatingElement: HTMLElement
  panelHost: HTMLElement | null
  preferredPlacement?: IntroFloatingPanelPlacement
  alignStart?: boolean
  targetElement: Element
  onPosition: (position: IntroFloatingPosition) => void
}): () => void {
  let disposed = false
  let updateSequence = 0
  let lastDelivered: IntroFloatingPosition | null = null
  const update = (): void => {
    const sequence = ++updateSequence
    void getIntroFloatingPosition(args)
      .then((position) => {
        // Ignore async positions from disposed trackers or superseded frames.
        if (disposed || sequence !== updateSequence) {
          return
        }
        // Suppress unchanged positions; ancestor scroll recomputes must not trigger React commits.
        if (arePositionsEqual(lastDelivered, position)) {
          return
        }
        lastDelivered = position
        args.onPosition(position)
      })
      .catch(() => undefined)
  }

  const tracker = createTargetMotionTracker(args.targetElement, update)
  // Observers wake frame tracking only during motion; animationFrame:true would poll while the intro is open.
  const stopAutoUpdate = autoUpdate(args.targetElement, args.floatingElement, () => {
    update()
    tracker.wake()
  })
  return () => {
    disposed = true
    tracker.stop()
    stopAutoUpdate()
  }
}

type TargetMotionTracker = { wake: () => void; stop: () => void }

// Why: parked between movements, per-frame only while the target is moving.
function createTargetMotionTracker(target: Element, onMove: () => void): TargetMotionTracker {
  let frameId: number | null = null
  let probeTimer: number | null = null
  let stopped = false
  let settledFrames = 0
  let lastRect = target.getBoundingClientRect()

  const park = (): void => {
    if (stopped || probeTimer !== null) {
      return
    }
    probeTimer = window.setTimeout(() => {
      probeTimer = null
      if (readMovement()) {
        onMove()
        startTracking()
        return
      }
      park()
    }, PARKED_PROBE_MS)
  }

  const readMovement = (): boolean => {
    const rect = target.getBoundingClientRect()
    const moved = !rectsMatch(lastRect, rect)
    lastRect = rect
    return moved
  }

  const trackFrame = (): void => {
    frameId = null
    if (stopped) {
      return
    }
    if (readMovement()) {
      settledFrames = 0
      onMove()
    } else {
      settledFrames += 1
    }
    if (settledFrames >= MOTION_SETTLE_FRAMES) {
      park()
      return
    }
    frameId = requestAnimationFrame(trackFrame)
  }

  const startTracking = (): void => {
    settledFrames = 0
    if (stopped || frameId !== null) {
      return
    }
    if (probeTimer !== null) {
      window.clearTimeout(probeTimer)
      probeTimer = null
    }
    frameId = requestAnimationFrame(trackFrame)
  }

  startTracking()
  return {
    wake: startTracking,
    stop: () => {
      stopped = true
      if (frameId !== null) {
        cancelAnimationFrame(frameId)
        frameId = null
      }
      if (probeTimer !== null) {
        window.clearTimeout(probeTimer)
        probeTimer = null
      }
    }
  }
}

function rectsMatch(a: DOMRect, b: DOMRect): boolean {
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height
}

function arePositionsEqual(a: IntroFloatingPosition | null, b: IntroFloatingPosition): boolean {
  return (
    a !== null &&
    a.panelPlacement === b.panelPlacement &&
    a.panelPosition.left === b.panelPosition.left &&
    a.panelPosition.top === b.panelPosition.top &&
    a.arrowPosition.left === b.arrowPosition.left &&
    a.arrowPosition.top === b.arrowPosition.top
  )
}

function getIntroCollisionBoundary(panelHost: HTMLElement | null): Boundary {
  return panelHost ?? 'clippingAncestors'
}

function getIntroFloatingPanelPlacement(placement: Placement): IntroFloatingPanelPlacement {
  const side = placement.split('-')[0]
  return side === 'top' || side === 'right' || side === 'bottom' ? side : 'left'
}

function getIntroFloatingArrowPosition(args: {
  arrowX?: number
  arrowY?: number
  panelPlacement: IntroFloatingPanelPlacement
}): CSSProperties {
  const staticSide = {
    top: 'bottom',
    right: 'left',
    bottom: 'top',
    left: 'right'
  }[args.panelPlacement]
  return {
    left: args.arrowX,
    top: args.arrowY,
    [staticSide]: -ARROW_HEIGHT
  }
}
