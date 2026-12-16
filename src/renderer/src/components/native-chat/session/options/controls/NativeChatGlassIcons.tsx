import { useLayoutEffect, useRef, type CSSProperties } from 'react'
function motes() {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  return Array.from({ length: 12 }, (_, i) => {
    const duration = 3.6 + random() * 3.4
    return (
      <i
        key={i}
        style={
          {
            top: `${22 + random() * 56}%`,
            '--t': 0.12 + (0.82 * i) / 11,
            '--b': 0.45 + random() * 0.55,
            '--sd': `${duration}s`,
            '--sdl': `${-random() * duration}s`,
            '--sx': `${random() * 90}%`
          } as CSSProperties
        }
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
    <div className="osp-dust" ref={ref} data-sp={speed}>
      {stars}
    </div>
  )
}

export function Bolt({ speed }: { speed: string }) {
  return speed === 'ultrafast' ? (
    <svg className="osp-spd osp-ult" viewBox="0 0 24 24" aria-hidden="true">
      <path
        className="b1"
        d="M10.4 2.2 3.6 11.2c-.25.33 0 .75.42.75H8.7l-1 5.8c-.08.5.5.75.83.33l6.9-9c.25-.33 0-.75-.42-.75H10.3l1-5.8c.08-.5-.5-.75-.9-.33z"
      />
      <path
        className="b2"
        d="M16.6 6.2 9.8 15.2c-.25.33 0 .75.42.75h4.68l-1 5.8c-.08.5.5.75.83.33l6.9-9c.25-.33 0-.75-.42-.75H16.5l1-5.8c.08-.5-.5-.75-.9-.33z"
      />
    </svg>
  ) : (
    <svg
      className={`osp-spd ${speed === 'standard' ? 'osp-std' : 'osp-fst'}`}
      viewBox="0 0 24 24"
      aria-hidden
    >
      <path d="M13.2 2.5 4.8 13.4c-.3.4 0 .9.5.9H11l-1.2 7c-.1.6.6.9 1 .4l8.4-10.9c.3-.4 0-.9-.5-.9H13l1.2-7c.1-.6-.6-.9-1-.4z" />
    </svg>
  )
}
