import { GlassStatus, useLogoMotion } from '@/components/agent/status/GlassStatus'
import { useGlassTheme } from '@/lib/glass-theme'
import { AgentStateDot } from '@/components/agent/status/AgentStateDot'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { cn } from '@/lib/class-names'
import type { TerminalTab } from '../../../../../shared/workspace-layout/terminal-tab-types'
import type { TerminalAgent } from '../../../../../shared/agent-status/identity/terminal-agent'
import '../../sidebar/workspace-card/activity/worktree-card-empty-inputs'
import { FilledBellIcon } from '../../sidebar/workspace-card/identity/worktree-card-glyphs'
import { ShellIcon } from '../../terminal/shells/ShellIcon'
import {
  terminalTabActivityToAgentDotState,
  type TerminalTabActivityStatus
} from './terminal-tab-activity-status'
import { useTranslate } from '@/i18n/use-translate'

type TerminalTabLeadingIconProps = {
  /** The tab's id: the logo's motion host key, shared with nothing else. */
  tabId?: string
  agent: TerminalAgent | null
  activityStatus: TerminalTabActivityStatus
  shell: TerminalTab['shellOverride']
  showUnreadActivity: boolean
  isActive: boolean
  /** Program-reported 0–100 for the tab's live work; fills the state ring. */
  progress?: number
  /** Shown in place of the agent's icon: a bot's tabs show the bot's picture. */
  identity?: React.ReactNode
}

type TerminalTabAgentIdentityIconProps = {
  agent: TerminalAgent
  isActive: boolean
  className?: string
}

function TerminalTabAgentIdentityIcon({
  agent,
  isActive,
  className
}: TerminalTabAgentIdentityIconProps): React.JSX.Element {
  return (
    <span
      className={cn('inline-flex', !isActive && 'opacity-70', className)}
      data-agent-icon={agent}
      aria-hidden
    >
      <AgentIcon agent={agent} size={12} />
    </span>
  )
}

export function TerminalTabLeadingIcon({
  tabId,
  agent,
  activityStatus,
  shell,
  showUnreadActivity,
  isActive,
  progress,
  identity
}: TerminalTabLeadingIconProps): React.JSX.Element {
  const t = useTranslate()
  const glass = useGlassTheme()
  const turn = useLogoMotion(
    glass && tabId ? `tab:${tabId}` : null,
    glass ? activityStatus : undefined,
    agent
  )
  if (glass && agent && !identity) {
    const state =
      activityStatus === 'done' ? 'done' : terminalTabActivityToAgentDotState(activityStatus)
    const bell = showUnreadActivity ? (
      <FilledBellIcon className="size-3 drop-shadow-sm" data-glass-bell="" />
    ) : null
    // Why: one slot, one structure. A background completion turns unread in the same update: the arc closes and the
    // bell comes in where it was (never side by side, so the title does not move), the label is there at once, and
    // the logo's host stays mounted so its completion turn plays. Unread over live work shows the bell, as elsewhere.
    const slot =
      state && !(showUnreadActivity && state !== 'done') ? (
        <GlassStatus state={state} progress={progress} fallback={bell} />
      ) : (
        bell
      )
    return (
      <span
        data-agent-activity-status={activityStatus}
        data-testid={showUnreadActivity ? 'tab-activity-bell' : undefined}
        aria-label={
          showUnreadActivity
            ? t(
                'auto.components.tab.bar.TerminalTabLeadingIcon.7ab2964bea',
                'Unread agent completion'
              )
            : undefined
        }
        className="mr-1 inline-flex shrink-0 items-center gap-1"
      >
        {slot && (
          <span data-glass-tab-slot="" className="inline-flex w-4 shrink-0 justify-center">
            {slot}
          </span>
        )}
        <span ref={turn} className="inline-flex">
          <TerminalTabAgentIdentityIcon agent={agent} isActive={isActive} />
        </span>
      </span>
    )
  }
  const identityIcon = identity ? (
    <span className={cn('inline-flex', !isActive && 'opacity-70')} aria-hidden>
      {identity}
    </span>
  ) : agent ? (
    <TerminalTabAgentIdentityIcon agent={agent} isActive={isActive} />
  ) : null
  if (showUnreadActivity) {
    return (
      <span
        data-testid="tab-activity-bell"
        aria-label={t(
          'auto.components.tab.bar.TerminalTabLeadingIcon.7ab2964bea',
          'Unread agent completion'
        )}
        className="mr-1 inline-flex shrink-0 items-center gap-1"
      >
        <FilledBellIcon className="size-3 text-amber-500 drop-shadow-sm" />
        {identityIcon}
      </span>
    )
  }

  // Live and error states show a dot beside identity; seen done and idle show only the identity icon.
  const dotState = terminalTabActivityToAgentDotState(activityStatus)
  if (dotState) {
    return (
      <span
        data-testid="tab-agent-activity-indicator"
        data-agent-activity-status={activityStatus}
        className="mr-1 inline-flex shrink-0 items-center gap-1"
      >
        {/* Why: the state glyph is self-describing and the tab title already has a tooltip; hover here stays quiet. */}
        <AgentStateDot state={dotState} size="md" title={null} progress={progress} />
        {/* Keep agent identity beside activity so parallel tabs remain distinguishable. */}
        {identityIcon}
      </span>
    )
  }

  if (identity) {
    return <span className="mr-1 inline-flex shrink-0">{identityIcon}</span>
  }

  if (agent) {
    return (
      <TerminalTabAgentIdentityIcon agent={agent} isActive={isActive} className="mr-1 shrink-0" />
    )
  }

  return (
    <span
      className={`mr-1 inline-flex shrink-0 ${isActive ? '' : 'opacity-70'}`}
      data-shell-icon={shell ?? 'generic'}
      aria-hidden
    >
      <ShellIcon shell={shell} size={12} />
    </span>
  )
}
