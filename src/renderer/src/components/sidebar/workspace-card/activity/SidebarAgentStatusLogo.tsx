import React from 'react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import type { AgentDotState } from '@/components/agent/status/AgentStateDot'
import { formatAgentProgressPercent } from '@/components/agent/status/AgentProgressRing'
import {
  observeOffscreenAnimation,
  OFFSCREEN_ANIMATION_ATTRIBUTE
} from '@/lib/window-activity/offscreen-animation-pause'
import { agentTypeToIconAgent } from '../../../../../../shared/agent-status/presentation/agent-type-icon-agent'
import type { AgentType } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { resolveRowProgramStatus } from '@/lib/program-status/agent-row-presentation'
import type { DashboardAgentRow } from '@/components/dashboard/rows/dashboard-agent-row'
import geminiUrl from '../../../../../../shared/agent-icons/gemini.png?url'

export type SidebarLogoState = 'running' | 'attention' | 'done' | 'failed' | 'idle'

// Only marks that stay legible as a one-colour silhouette carry state; Antigravity wears Gemini's star here.
const STATUS_LOGO_AGENTS = new Set(['codex', 'claude', 'claude-agent-teams', 'antigravity'])

export type SidebarLogoStatus = { state: SidebarLogoState; label: string; progress?: number }

/** Whether a sidebar row shows its identity icon, and the status that icon's logo carries (null keeps the slot). */
export function sidebarRowLogo(
  agent: Pick<DashboardAgentRow, 'agentType' | 'rowSource' | 'entry' | 'childRow'>,
  state: AgentDotState,
  unread: boolean,
  label: string,
  hideIcon = false
): {
  shown: boolean
  status: SidebarLogoStatus | null
  icon: { agentType: AgentType; status: SidebarLogoStatus | null }
} {
  // Child agentType holds a name, not a provider, so subagent rows never draw an identity icon.
  const shown = !hideIcon && agent.rowSource !== 'subagent'
  const logoState = shown ? sidebarLogoState(agent.agentType, state, unread) : null
  const { progress } = resolveRowProgramStatus(agent).presentation
  const status = logoState && {
    state: logoState,
    label,
    ...(progress === undefined ? {} : { progress })
  }
  return { shown, status, icon: { agentType: agent.agentType, status } }
}

/** Sidebar rows draw Antigravity as Gemini's star even when their status slot carries the state. */
export function sidebarWearsStar(agentType: AgentType): boolean {
  return agentTypeToIconAgent(agentType) === 'antigravity'
}

/** The state a sidebar row's logo carries, or null when the row keeps its status glyph. */
export function sidebarLogoState(
  agentType: AgentType,
  state: AgentDotState,
  unread: boolean
): SidebarLogoState | null {
  const icon = agentTypeToIconAgent(agentType)
  if (!icon || !STATUS_LOGO_AGENTS.has(icon)) {
    return null
  }
  switch (state) {
    case 'working':
      return 'running'
    case 'waiting':
    case 'blocked':
    case 'permission':
      return 'attention'
    case 'failed':
      return 'failed'
    case 'done':
      return unread ? 'done' : 'idle'
    case 'idle':
      return 'idle'
    // Monitoring, a user Stop and missing evidence keep their own glyph instead of a false alarm.
    case 'monitoring':
    case 'interrupted':
    case 'unverifiable':
    case 'unconfirmed':
      return null
  }
}

function settleDegrees(body: HTMLElement): number {
  const matrix = new DOMMatrixReadOnly(getComputedStyle(body).transform)
  return (Math.atan2(matrix.b, matrix.a) * (180 / Math.PI) + 360) % 360
}

type Props = { agentType: AgentType; state: SidebarLogoState }

/** The agent's logo as its status: gold and turning while it works, upright for anything that needs you. */
export class SidebarAgentStatusLogo extends React.PureComponent<Props> {
  private body: HTMLSpanElement | null = null
  private stopObserving: () => void = () => {}

  private setBody = (element: HTMLSpanElement | null): void => {
    this.stopObserving()
    this.stopObserving = observeOffscreenAnimation(element)
    this.body = element
  }

  // Why a snapshot: the turn's angle must be read before the commit removes the running animation.
  getSnapshotBeforeUpdate(previous: Props): number | null {
    return previous.state === 'running' && this.props.state !== 'running' && this.body
      ? settleDegrees(this.body)
      : null
  }

  componentDidUpdate(_previous: Props, _state: unknown, angle: number | null): void {
    const body = this.body
    if (
      angle === null ||
      angle < 1 ||
      !body ||
      body.hasAttribute(OFFSCREEN_ANIMATION_ATTRIBUTE) ||
      typeof body.animate !== 'function' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return
    }
    // Finish the turn forward to upright instead of snapping back.
    body.animate([{ transform: `rotate(${angle}deg)` }, { transform: 'rotate(360deg)' }], {
      duration: 240 + ((360 - angle) / 360) * 520,
      easing: 'cubic-bezier(0.3, 0.75, 0.35, 1)'
    })
  }

  componentWillUnmount(): void {
    this.stopObserving()
  }

  render(): React.JSX.Element | null {
    const icon = agentTypeToIconAgent(this.props.agentType)
    if (!icon) {
      return null
    }
    const star = icon === 'antigravity'
    return (
      <span
        className="sidebar-agent-logo"
        data-logo-state={this.props.state}
        data-logo-mark={star ? 'gemini' : icon}
        aria-hidden="true"
      >
        <span ref={this.setBody} className="sidebar-agent-logo-body">
          {star ? (
            <img
              className="sidebar-agent-logo-brand"
              src={geminiUrl}
              width={15}
              height={15}
              alt=""
            />
          ) : (
            <span className="sidebar-agent-logo-brand">
              <AgentIcon agent={icon} size={15} />
            </span>
          )}
          {star ? (
            <span
              className="sidebar-agent-logo-tint sidebar-agent-logo-mask"
              style={{ maskImage: `url("${geminiUrl}")` }}
            />
          ) : (
            <span className="sidebar-agent-logo-tint">
              <AgentIcon agent={icon} size={15} monochrome />
            </span>
          )}
        </span>
        <span className="sidebar-agent-logo-mark">{this.props.state === 'failed' ? '!' : '?'}</span>
      </span>
    )
  }
}

/** Determinate progress beside the time once the status slot is gone. */
export function SidebarLogoProgress({
  status
}: {
  status: SidebarLogoStatus
}): React.JSX.Element | null {
  const { progress, state, label } = status
  if (progress === undefined || (state !== 'running' && state !== 'attention')) {
    return null
  }
  const clamped = Math.min(100, Math.max(0, Math.round(progress)))
  return (
    <span
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      aria-label={label}
      data-sidebar-logo-progress=""
      className="sidebar-agent-logo-progress shrink-0 text-3xs font-medium tabular-nums"
      data-logo-state={state}
    >
      {formatAgentProgressPercent(clamped)}
    </span>
  )
}
