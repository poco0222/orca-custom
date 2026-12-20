import { CircleAlert } from 'lucide-react'
import {
  cloneElement,
  isValidElement,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { AgentStateDot, agentStateLabel, type AgentDotState } from './AgentStateDot'
import { logoHover, logoMotionReduced, logoTurn, releaseLogoHost, setLogoHost } from './logo-motion'

const rank = (state: AgentDotState) => {
  if (['permission', 'waiting', 'blocked'].includes(state)) {
    return 3
  }
  if (state === 'failed') {
    return 2
  }
  return state === 'working' ? 1 : 0
}
/** The count's colour family: a pending question, a failure, or work. */
function countKind(state: AgentDotState): 'pending' | 'failed' | 'running' {
  return rank(state) === 3 ? 'pending' : state === 'failed' ? 'failed' : 'running'
}

export function priorityState(a: AgentDotState, b?: AgentDotState): AgentDotState {
  return b && rank(b) > rank(a) ? b : a
}

export function GlassStatus({
  state,
  count = 1,
  progress,
  completion,
  fallback = null,
  beside = false
}: {
  state: AgentDotState
  count?: number
  progress?: number
  completion?: ReactNode
  fallback?: ReactNode
  /** Keep the fallback (a row's time) beside the running arc, so finishing only removes the arc. */
  beside?: boolean
}): ReactNode {
  const previous = useRef(state)
  const [closing, setClosing] = useState(false)
  const [enter, setEnter] = useState(false)
  useLayoutEffect(() => {
    // Only a real completion (working -> done) closes the arc and brings the time in; a failure, a wait or a
    // remount shows its own state at once.
    const complete = previous.current === 'working' && state === 'done'
    previous.current = state
    if (!complete || logoMotionReduced()) {
      setClosing(false)
      setEnter(false)
      return
    }
    setClosing(true)
    const timer = window.setTimeout(() => {
      setClosing(false)
      setEnter(true)
    }, 260)
    return () => window.clearTimeout(timer)
  }, [state])
  const run = (arc: ReactNode): ReactNode =>
    beside && fallback ? (
      <span data-glass-run="">
        {arc}
        {fallback}
      </span>
    ) : (
      arc
    )
  if (closing && state === 'done') {
    return run(
      <span data-glass-status="" data-closing="" aria-hidden>
        <AgentStateDot state="working" size="sm" title={null} />
      </span>
    )
  }
  if (state === 'done' && completion) {
    return run(<span data-glass-status="">{completion}</span>)
  }
  if (enter && !beside && state === 'done' && isValidElement<Record<string, unknown>>(fallback)) {
    return typeof fallback.type === 'string' ? (
      cloneElement(fallback, { 'data-glass-time-enter': '' })
    ) : (
      <span data-glass-time-enter="" className="inline-flex">
        {fallback}
      </span>
    )
  }
  if (state === 'done' || state === 'interrupted' || state === 'idle') {
    return fallback
  }
  const status = (
    <span data-glass-status="" title={agentStateLabel(state)}>
      {count > 1 && <span data-glass-count={countKind(state)}>{count > 9 ? '9+' : count}</span>}
      {state === 'failed' ? (
        <CircleAlert size={14} aria-label={agentStateLabel(state)} />
      ) : (
        <AgentStateDot state={state} size="sm" progress={progress} title={null} />
      )}
    </span>
  )
  return state === 'working' ? run(status) : status
}

/**
 * The brand logo's host for logo-motion: registers the element under `key` and turns the logo once on a real
 * completion (working -> done). A row that starts running while the pointer is already on it begins to spin; one
 * that stops running for anything but a completion coasts home.
 */
export function useLogoMotion(
  key: string | null,
  state: string | undefined,
  agent: string | null
): (element: HTMLElement | null) => void {
  const element = useRef<HTMLElement | null>(null)
  const previous = useRef(state)
  const ref = useCallback(
    (next: HTMLElement | null) => {
      if (key && element.current && element.current !== next) {
        releaseLogoHost(key, element.current)
      }
      element.current = next
      if (key && next) {
        setLogoHost(key, next)
      }
    },
    [key]
  )
  useLayoutEffect(() => {
    const prev = previous.current
    previous.current = state
    if (!key || state === undefined || prev === state) {
      return
    }
    if (prev === 'working' && state === 'done') {
      logoTurn(key, agent)
    } else if (state === 'working') {
      if (element.current?.closest('[data-workspace-agent-row]')?.matches(':hover')) {
        logoHover(key, agent, true)
      }
    } else if (prev === 'working') {
      logoHover(key, agent, false)
    }
  }, [state, key, agent])
  return ref
}
