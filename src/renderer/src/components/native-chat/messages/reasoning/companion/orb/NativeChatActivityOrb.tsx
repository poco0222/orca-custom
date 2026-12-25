import { useEffect, useState } from 'react'
import { ThinkingOrb } from './ThinkingOrb'
import type { NativeChatActivityLook } from './native-chat-activity-look'
import type { ThinkingOrbState } from './thinking-orbs'
import './native-chat-activity-orb.css'

/** Between two steps nothing runs for a moment; the orb keeps its last step instead of flashing the wait. */
const BETWEEN_STEPS_MS = 1000
const STEPS: ReadonlySet<NativeChatActivityLook> = new Set([
  'searching',
  'shaping',
  'working',
  'listening',
  'solving',
  'composing'
])

function useSettledLook(look: NativeChatActivityLook | null): NativeChatActivityLook {
  const [shown, setShown] = useState<NativeChatActivityLook>(look ?? 'breathing')
  const between = look === 'breathing' && STEPS.has(shown)
  // An ended turn keeps its orb until the guide has taken it away.
  if (look !== null && look !== shown && !between) {
    setShown(look)
  }
  useEffect(() => {
    if (!between) {
      return
    }
    const timer = window.setTimeout(() => setShown('breathing'), BETWEEN_STEPS_MS)
    return () => window.clearTimeout(timer)
  }, [between])
  return shown
}

type Layer = { id: number; orb: ThinkingOrbState; slow: boolean }

function layerFor(look: Exclude<NativeChatActivityLook, 'ending'>, id: number): Layer {
  return look === 'limited' ? { id, orb: 'breathing', slow: true } : { id, orb: look, slow: false }
}

/** The chat's one orb: what its agent does right now, each step blending into the next. */
export function NativeChatActivityOrb({
  look,
  still,
  held
}: {
  look: NativeChatActivityLook | null
  still: boolean
  held: boolean
}): React.JSX.Element {
  const shown = useSettledLook(look)
  const ending = shown === 'ending'
  const [layers, setLayers] = useState<readonly Layer[]>(() => [
    layerFor(ending ? 'breathing' : shown, 0)
  ])
  const top = layers.at(-1)!
  if (!ending) {
    const next = layerFor(shown, top.id + 1)
    if (next.orb !== top.orb || next.slow !== top.slow) {
      setLayers([top, next])
    }
  }
  return (
    <span data-activity-orb={ending ? 'ending' : 'moving'}>
      {(still ? [top] : layers).map((layer) => (
        <span
          key={layer.id}
          data-activity-orb-layer={layer === top ? 'shown' : 'leaving'}
          onAnimationEnd={
            layer === top
              ? undefined
              : () => setLayers((now) => now.filter(({ id }) => id !== layer.id))
          }
        >
          <ThinkingOrb
            state={layer.orb}
            speed={layer.slow ? 0.45 : 1}
            still={still}
            held={held || ending}
          />
        </span>
      ))}
    </span>
  )
}
