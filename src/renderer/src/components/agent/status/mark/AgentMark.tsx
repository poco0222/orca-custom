import type { ReactNode } from 'react'
import { handleAgentMarkAnimationStart } from '@/components/ui/shared-animation-clock'
import { observeOffscreenAnimation } from '@/lib/window-activity/offscreen-animation-pause'
import type { AgentMarkKind } from './agent-mark'
import './agent-mark.css'

// lucide's Activity, drawn as if 100 long at any size.
const HEARTBEAT = {
  d: 'M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2',
  pathLength: 100
}
const DISC = <circle data-fill="" cx="12" cy="12" r="10.2" />

const SHAPES: Record<Exclude<AgentMarkKind, 'running'>, ReactNode> = {
  command: (
    <>
      <path data-trace="" {...HEARTBEAT} />
      <path data-beat="tail" {...HEARTBEAT} />
      <path data-beat="head" {...HEARTBEAT} />
    </>
  ),
  question: (
    <>
      {DISC}
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01" />
    </>
  ),
  failed: (
    <>
      {DISC}
      <path d="M12 6.6v6.2M12 17.2h.01" />
    </>
  ),
  done: (
    <>
      {DISC}
      <path d="m7.2 12.5 3.3 3.2 6.3-6.8" />
    </>
  ),
  stopped: (
    <>
      <rect data-fill="" x="2.2" y="2.2" width="19.6" height="19.6" rx="5.6" />
      <path d="M8.1 12h.01M15.9 12h.01" />
    </>
  ),
  idle: (
    <>
      <path data-fill="" d="M11.4 3.2a9.4 9.4 0 1 0 9.7 11.9 7.6 7.6 0 0 1-9.7-11.9z" />
      <circle data-fill="" cx="18.6" cy="6" r="2" />
    </>
  )
}

/** A status mark on its own, 11px or, while it moves, 12px. Decorative: its row says the state in words. */
export function AgentMark({ kind }: { kind: AgentMarkKind }): React.JSX.Element {
  const moving = kind === 'running' || kind === 'command'
  return (
    <span
      key={kind}
      ref={moving ? observeOffscreenAnimation : undefined}
      onAnimationStart={moving ? handleAgentMarkAnimationStart : undefined}
      data-agent-mark={kind}
      aria-hidden
    >
      {kind === 'running' ? (
        // The person and the agent circling each other, each with three fading echoes.
        <span data-agent-mark-stars="">
          {['agent', 'person'].flatMap((star) =>
            [3, 2, 1, 0].map((echo) => (
              <i key={`${star}${echo}`} data-star={star} data-echo={echo} />
            ))
          )}
        </span>
      ) : (
        <svg viewBox="0 0 24 24">{SHAPES[kind]}</svg>
      )}
    </span>
  )
}

/** A mark in the corner of the logo beside it; the parent carries `data-agent-marked` so the logo gives way. */
export function AgentMarkBadge({ kind }: { kind: AgentMarkKind }): React.JSX.Element {
  return (
    <span data-agent-mark-badge="">
      <AgentMark kind={kind} />
    </span>
  )
}
