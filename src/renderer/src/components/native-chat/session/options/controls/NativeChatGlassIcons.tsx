import { useLayoutEffect, useRef, type CSSProperties } from 'react'
export function glassStyle(
  style: CSSProperties & Record<`--${string}`, string | number>
): CSSProperties {
  return style
}

function motes() {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  return Array.from({ length: 12 }, (_, i) => {
    const duration = 3.6 + random() * 3.4
    return (
      <i
        key={i}
        style={glassStyle({
          top: `${22 + random() * 56}%`,
          '--t': 0.12 + (0.82 * i) / 11,
          '--b': 0.45 + random() * 0.55,
          '--sd': `${duration}s`,
          '--sdl': `${-random() * duration}s`,
          '--sx': `${random() * 90}%`
        })}
      />
    )
  })
}
const stars = motes()
export function Dust({ speed }: { speed: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const rate = useRef<number | null>(null)
  useLayoutEffect(() => {
    const animations = ref.current
      ?.getAnimations({ subtree: true })
      .filter((a) => 'animationName' in a && a.animationName === 'osp-drift')
    if (!animations?.length) {
      return
    }
    const target = speed === 'ultrafast' ? 3 : speed === 'fast' ? 1.8 : 1
    const from = rate.current ?? target
    const start = performance.now()
    let frame = 0
    function step(now: number) {
      const k = from === target ? 1 : Math.max(0, Math.min(1, (now - start) / 400))
      const eased = k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) ** 2
      const next = from + (target - from) * eased
      rate.current = next
      animations?.forEach((animation) => {
        animation.playbackRate = next
      })
      if (k < 1) {
        frame = requestAnimationFrame(step)
      }
    }
    step(start)
    return () => cancelAnimationFrame(frame)
  }, [speed])
  return (
    <div data-osp-part="dust" ref={ref} data-sp={speed}>
      {stars}
    </div>
  )
}

/** Hugeicons "sparkle" (Stroke Rounded, MIT), cropped so it fills 13px. */
export function EffortStar() {
  return (
    <svg data-osp-part="star" width="13" height="13" viewBox="4 4 16 16" aria-hidden="true">
      <path d="M10.528 7.14c.78-1.427 1.17-2.14 1.468-2.14s.688.713 1.468 2.14c.803 1.468 1.875 2.553 3.385 3.38c1.429.783 2.143 1.174 2.143 1.472s-.715.69-2.145 1.474c-1.466.803-2.55 1.877-3.376 3.389C12.689 18.285 12.298 19 12 19s-.69-.716-1.472-2.147c-.803-1.468-1.876-2.554-3.385-3.38c-1.434-.786-2.15-1.178-2.15-1.477c0-.298.716-.69 2.15-1.476c1.51-.827 2.582-1.912 3.385-3.38" />
    </svg>
  )
}

// Hugeicons "flash" (Stroke Rounded, MIT); Ultrafast is the same outline twice at 79%.
export function Bolt({ speed }: { speed: string }) {
  return speed === 'ultrafast' ? (
    <svg data-bolt="ultrafast" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3.68 9.45l5.53-7.1c.43-.56 1.24-.21 1.24 .53V8.38c0 .44 .32 .8 .71 .8H13.85c.61 0 .94 .81 .53 1.33l-5.53 7.1c-.43 .55-1.24 .21-1.24-.53V11.58c0-.44-.32-.8-.71-.8H4.21c-.61 0-.94-.81-.53-1.33" />
      <path d="M9.88 13.45l5.53-7.1c.43-.56 1.24-.21 1.24 .53V12.38c0 .44 .32 .8 .71 .8H20.05c.61 0 .94 .81 .53 1.33l-5.53 7.1c-.43 .55-1.24 .21-1.24-.53V15.58c0-.44-.32-.8-.71-.8H10.41c-.61 0-.94-.81-.53-1.33" />
    </svg>
  ) : (
    <svg data-bolt={speed === 'standard' ? 'standard' : 'fast'} viewBox="0 0 24 24" aria-hidden>
      <path d="M5.226 11.33l6.998-8.983c.547-.703 1.573-.266 1.573.67V9.97c0 .56.402 1.015.899 1.015H18.1c.773 0 1.185 1.03.674 1.686l-6.998 8.983c-.547.702-1.573.265-1.573-.671V14.03c0-.56-.403-1.015-.899-1.015H5.9c-.773 0-1.185-1.03-.674-1.686" />
    </svg>
  )
}
