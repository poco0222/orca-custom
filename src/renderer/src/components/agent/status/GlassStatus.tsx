import { CircleAlert } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AgentStateDot, agentStateLabel, type AgentDotState } from './AgentStateDot'

const rank = (state: AgentDotState) => {
  if (['permission', 'waiting', 'blocked'].includes(state)) {
    return 3
  }
  if (state === 'failed') {
    return 2
  }
  return state === 'working' ? 1 : 0
}
export function priorityState(a: AgentDotState, b?: AgentDotState): AgentDotState {
  return b && rank(b) > rank(a) ? b : a
}

export function GlassStatus({
  state,
  count = 1,
  progress,
  fallback = null
}: {
  state: AgentDotState
  count?: number
  progress?: number
  fallback?: ReactNode
}): ReactNode {
  const previous = useRef(state)
  const [closing, setClosing] = useState(false)
  useLayoutEffect(() => {
    const complete = previous.current === 'working' && state === 'done'
    previous.current = state
    if (
      !complete ||
      document.documentElement.hasAttribute('data-reduce-effects') ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setClosing(false)
      return
    }
    setClosing(true)
    const timer = window.setTimeout(() => setClosing(false), 260)
    return () => window.clearTimeout(timer)
  }, [state])
  if (closing && state === 'done') {
    return (
      <span data-glass-status="" data-closing="" aria-hidden>
        <AgentStateDot state="working" size="sm" title={null} />
      </span>
    )
  }
  if (state === 'done' || state === 'interrupted' || state === 'idle') {
    return fallback
  }
  return (
    <span data-glass-status="" title={agentStateLabel(state)}>
      {count > 1 && <span>{count > 9 ? '9+' : count}</span>}
      {state === 'failed' ? (
        <CircleAlert size={14} aria-label={agentStateLabel(state)} />
      ) : (
        <AgentStateDot state={state} size="sm" progress={progress} title={null} />
      )}
    </span>
  )
}

export function useAgentTurn(state: string | undefined, agent: string | null) {
  const ref = useRef<HTMLSpanElement>(null)
  const previous = useRef(state)
  useLayoutEffect(() => {
    const wasBusy = previous.current === 'working'
    previous.current = state
    const element = ref.current
    if (
      !element ||
      !wasBusy ||
      state !== 'done' ||
      !agent ||
      document.documentElement.hasAttribute('data-reduce-effects') ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return
    }
    const angle =
      agent === 'codex'
        ? 60
        : agent === 'claude'
          ? 30
          : agent === 'antigravity' || agent === 'gemini'
            ? 90
            : 0
    if (!angle) {
      return
    }
    const turn = element.animate([{ rotate: '0deg' }, { rotate: `${angle}deg` }], {
      duration: 480,
      easing: 'ease-out'
    })
    return () => turn.cancel()
  }, [state, agent])
  return ref
}
