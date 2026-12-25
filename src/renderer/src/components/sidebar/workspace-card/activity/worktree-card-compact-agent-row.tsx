import { navigateAgent, GlassLane } from './GlassLane'
import { GlassTreeRowBody } from './GlassTreeRowBody'
import { useLogoMotion, priorityState } from '@/components/agent/status/GlassStatus'
import * as glassRow from './glass-row-interaction'
import React, { useCallback } from 'react'
import {
  DashboardAgentChildDisclosure,
  SidebarInlineAgentCliIcon
} from '@/components/dashboard/rows/DashboardAgentChildDisclosure'
import {
  AgentStateDot,
  agentStateLabel,
  agentStateProgressLabel,
  type AgentDotState
} from '@/components/agent/status/AgentStateDot'
import { agentMarkFor } from '@/components/agent/status/mark/agent-mark'
import { SidebarLogoProgress, sidebarRowLogo } from './SidebarAgentStatusLogo'
import { agentChildRowText } from '@/components/agent/status/agent-child-row-text'
import { SidebarChildDetails, sidebarChildTitle, sidebarMainTitle } from './SidebarChildDetails'
import type { DashboardAgentRow as DashboardAgentRowData } from '@/components/dashboard/rows/dashboard-agent-row'
import { formatAgentTypeLabel } from '../../../../../../shared/agent-status/presentation/agent-type-label'
import { cn } from '@/lib/class-names'
import { viewClaudeAgentFromRow } from '@/lib/agent-session/navigation/claude-agent-row-view'
import { useClaudeAgentRowView } from '@/components/dashboard/rows/use-claude-agent-row-view'
import { useAgentSendTargetRow } from '@/components/dashboard/rows/use-agent-send-target-row'
import './worktree-card-agent-summary'
import { agentRowDisplayDotState as getAgentDotState } from '../../../../../../shared/agent-row-dot-state'
import { getAgentRowPrimaryText } from '../../../../../../shared/agent-status/presentation/agent-row-primary-text'
import { useAgentRowConversationNaming } from '@/components/dashboard/rows/use-agent-row-conversation-name'
import { ForkMarkedName } from '@/components/native-chat/fork/ForkMarkedName'
import { forkMarkedNameText } from '@/components/native-chat/fork/fork-marked-name-text'
import { lastEnteredDoneAt } from '@/components/dashboard/rows/agent-finished-timestamp'
import CacheTimer, { usePromptCacheCountdownForPane } from './CacheTimer'
import { formatUiShortTimeAgo } from '@/i18n/short-time-ago'
import { formatShortTimeAgo } from '../../../../../../shared/time-format/short-time-ago'
import { getCompactAgentFallbackLabel, useCompactAgentRowStatus } from './compact-agent-row-status'
import { SessionOutputRate } from './SessionOutputRate'
import { getCompactAgentLineOrder } from './worktree-card-compact-agent-line-order'
import { resolveRowProgramStatus } from '@/lib/program-status/agent-row-presentation'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useAgentRowMenuTrigger } from '../../workspace-actions/context-menu/agent-row-menu-target'

export { getCompactAgentStatus } from './compact-agent-row-status'

function getCompactAgentPrimary(
  agent: DashboardAgentRowData,
  conversationName: string | null
): string {
  const prompt = conversationName ?? getAgentRowPrimaryText(agent.entry)
  return prompt || agentStateLabel(getAgentDotState(agent))
}

/** When the row's short age counts from: when it finished, else when it started. */
export function getCompactAgentTimestamp(agent: DashboardAgentRowData): number | null {
  const doneAt = lastEnteredDoneAt(agent)
  if (doneAt !== null) {
    return doneAt
  }
  const startedAt = agent.startedAt > 0 ? agent.startedAt : agent.entry.stateStartedAt
  return startedAt > 0 ? startedAt : null
}

function getCompactAgentTime(
  agent: DashboardAgentRowData,
  now: number,
  intlLocale: string
): { short: string; full: string } | null {
  const at = getCompactAgentTimestamp(agent)
  return at === null
    ? null
    : { short: formatShortTimeAgo(at, now), full: formatUiShortTimeAgo(at, intlLocale, now) }
}

type CompactAgentRowProps = {
  showModel?: boolean
  agent: DashboardAgentRowData
  now: number
  parentConversationDescription?: string
  onActivate: (tabId: string, paneKey: string) => void
  // Send-target mode temporarily turns compact rows into the picker, matching full agent rows.
  sendTargetStatus?: 'eligible' | 'disabled' | 'sending'
  sendTargetDisabledReason?: string
  onSendTargetClick?: (paneKey: string) => void
  childAgentCount?: number
  childAgentsExpanded?: boolean
  // Shown beside the collapsed count so hidden sub-agent work stays visible.
  collapsedChildAgentsState?: AgentDotState
  onToggleChildAgents?: () => void
  isFocusedPane?: boolean
  hasFocusedDescendant?: boolean
  hideIdentityIcon?: boolean
  cacheTimerActive?: boolean
  isUnvisited?: boolean
}

export const CompactAgentRow = React.memo(function CompactAgentRow({
  agent,
  showModel = true,
  now,
  parentConversationDescription,
  onActivate,
  sendTargetStatus,
  sendTargetDisabledReason,
  onSendTargetClick,
  childAgentCount,
  childAgentsExpanded = false,
  collapsedChildAgentsState,
  onToggleChildAgents,
  isFocusedPane = false,
  hasFocusedDescendant = false,
  hideIdentityIcon = false,
  cacheTimerActive = true,
  isUnvisited = false
}: CompactAgentRowProps) {
  const intlLocale = useIntlLocale()
  const t = useTranslate()
  const view = useClaudeAgentRowView(agent)
  const { glass, tree: inTree } = glassRow.useGlassRow(sendTargetStatus)
  const highlighted = view ? view.current && view.focused : isFocusedPane
  const hasChildDisclosure =
    typeof childAgentCount === 'number' &&
    childAgentCount > 0 &&
    typeof onToggleChildAgents === 'function'
  // Child agentType contains its name, not a provider; nesting conveys identity without a misleading letter icon.
  const hideIcon = hideIdentityIcon || agent.rowSource === 'subagent'
  const { presentation, dotStateOverride } = resolveRowProgramStatus(agent)
  const dotState = dotStateOverride ?? getAgentDotState(agent)
  const { name: conversationName, forked, userNamed } = useAgentRowConversationNaming(agent)
  const child = agent.childRow && agentChildRowText(agent.childRow, now)
  const primary = child?.lead ?? getCompactAgentPrimary(agent, conversationName)
  const forkNamed = forked && conversationName !== null
  const isLineageChild = agent.lineage?.depth === 1
  const status = useCompactAgentRowStatus(
    agent,
    now,
    presentation,
    t,
    sendTargetStatus !== undefined
  )
  const separator = sendTargetStatus ? ' - ' : ' · '
  // Native CLI icon already identifies the provider; only an icon-less row needs its name in text.
  const secondary = status || (hideIcon ? getCompactAgentFallbackLabel(agent) : '')
  // A child's tool step or message is live output; its other details are states or its role.
  const childOutput =
    !sendTargetStatus && ['operation', 'message'].includes(agent.childRow?.detail?.kind ?? '')
  const { leadingText, trailingText } = child
    ? { leadingText: child.lead, trailingText: childOutput ? '' : child.trail }
    : getCompactAgentLineOrder(agent, primary, secondary, t)
  const details = (isLineageChild || child) && !sendTargetStatus
  const short = details
    ? sidebarChildTitle(agent, primary, Boolean(userNamed || forkNamed), showModel)
    : inTree && !sendTargetStatus && sidebarMainTitle(agent, primary, showModel)
  const shownText = (text: string): string =>
    text !== primary
      ? text
      : forkNamed
        ? forkMarkedNameText(t, text)
        : short && short.name
          ? `${short.name} · ${short.title}`
          : text
  const shownNode = (text: string): React.ReactNode =>
    text === primary && short ? (
      <>
        {short.name && (
          <span className="font-medium text-foreground">
            {short.name}
            <span data-agent-model-separator=""> · </span>
          </span>
        )}
        {forkNamed ? <ForkMarkedName name={text} /> : short.title}
      </>
    ) : forkNamed && text === primary ? (
      <ForkMarkedName name={text} />
    ) : (
      text
    )
  const rowTitle = `${shownText(leadingText)}${trailingText ? `${separator}${shownText(trailingText)}` : ''}`
  const model = agent.entry.model?.trim() ?? ''
  // The model preference controls the CLI tooltip and child prefix.
  const cliTooltipLabel = [formatAgentTypeLabel(agent.agentType), showModel ? model : '']
    .filter(Boolean)
    .join(' · ')
  const time = getCompactAgentTime(agent, now, intlLocale)
  const cacheTimer = usePromptCacheCountdownForPane(agent.paneKey, cacheTimerActive)

  const handleActivate = useCallback(
    (e?: React.MouseEvent) => {
      e?.stopPropagation()
      // Child agents activate their spawning parent pane because they have no pane of their own.
      onActivate(agent.tab.id, agent.activationPaneKey ?? agent.paneKey)
      void viewClaudeAgentFromRow(agent)
    },
    [agent, onActivate]
  )
  const press = (event?: React.MouseEvent): void => {
    if (glass && hasChildDisclosure) {
      glassRow.glassParentPress(event, {
        active: () => (view ? highlighted : glassRow.isPaneActiveNow(agent)),
        paneKey: agent.paneKey,
        expanded: childAgentsExpanded,
        toggle: onToggleChildAgents,
        activate: handleActivate,
        legacy: inTree ? undefined : { highlighted }
      })
      return
    }
    handleActivate(event)
  }
  const menuTrigger = useAgentRowMenuTrigger(agent, handleActivate, sendTargetStatus)
  const sendTargetRow = useAgentSendTargetRow(agent.paneKey, sendTargetStatus, onSendTargetClick)
  const timestamp = (
    <span
      data-agent-row-time=""
      className={cn(
        'min-w-10 shrink-0 text-right text-3xs tabular-nums whitespace-nowrap',
        highlighted ? 'text-foreground/80' : 'text-muted-foreground/85'
      )}
    >
      {time?.full}
    </span>
  )

  // Focused fills wash out muted text; brighten the lead while preserving unread emphasis.
  const leadClassName = cn(
    isUnvisited ? 'font-semibold text-foreground' : 'font-normal text-foreground/80',
    highlighted && !isUnvisited && 'text-foreground'
  )

  const line = (
    <span
      className="min-w-0 flex-1 truncate"
      title={details || sendTargetDisabledReason ? undefined : rowTitle}
    >
      <span className={leadClassName}>{shownNode(leadingText)}</span>
      {trailingText && (
        <span className={highlighted ? 'text-foreground/80' : 'text-muted-foreground'}>
          {separator}
          {shownNode(trailingText)}
        </span>
      )}
    </span>
  )

  // Count pill carries collapsed child count + priority dot; keep only output rate and cache timer here.
  // A provider subagent has no pane of its own, so its parent's rate is never repeated here.
  const outputRate = !child && agent.rowSource !== 'subagent' && !sendTargetStatus && (
    <SessionOutputRate agent={agent} inTree={glass && inTree} />
  )
  const cacheCountdown = cacheTimer && (
    <CacheTimer startedAt={cacheTimer.startedAt} ttlMs={cacheTimer.ttlMs} />
  )
  const rowBadges = (
    <>
      {outputRate}
      {cacheCountdown}
    </>
  )

  const stateDot = (
    <AgentStateDot
      state={agent.childRow?.displayState ?? dotState}
      size="sm"
      title={sendTargetDisabledReason ? null : undefined}
      tooltipSide="right"
      progress={presentation.progress}
      unread={isUnvisited}
    />
  )
  const statusState = agent.childRow?.displayState ?? dotState
  // The glass tree's logos hold still under their marks; elsewhere a glass row turns on hover.
  const logoKey = glass && !inTree ? `tree:${agent.paneKey}` : null
  const logoTurn = useLogoMotion(logoKey, glass ? statusState : undefined, agent.agentType)
  const logoStatusLabel =
    isUnvisited && statusState === 'done'
      ? t('workspace.activity.unreadLabel', '{{status}} · Unread', {
          status: agentStateLabel(statusState, t)
        })
      : agentStateProgressLabel(statusState, presentation.progress, agentStateLabel(statusState, t))
  const logo = sidebarRowLogo(agent, statusState, isUnvisited, logoStatusLabel, hideIcon)

  const mark = agentMarkFor(statusState, agent.childRow ? undefined : agent.entry)

  const folded = hasChildDisclosure && !childAgentsExpanded
  const signal = folded ? priorityState(statusState, collapsedChildAgentsState) : statusState
  const rowBody =
    glass && inTree ? (
      <GlassTreeRowBody
        agentType={agent.agentType}
        hideIcon={hideIcon}
        tooltipLabel={cliTooltipLabel}
        state={statusState}
        // Read, a finished session goes back to its whole logo.
        mark={mark === 'done' && !isUnvisited ? null : mark}
        stateLabel={logoStatusLabel}
        progress={presentation.progress}
        title={leadingText === primary && short ? short.title : leadingText}
        forked={forkNamed && leadingText === primary}
        titleClassName={leadClassName}
        hoverTitle={details || sendTargetDisabledReason ? undefined : rowTitle}
        notice={trailingText}
        model={showModel ? (short && short.name) || '' : null}
        time={time}
        count={hasChildDisclosure ? childAgentCount : 0}
        folded={folded}
        hiddenState={collapsedChildAgentsState}
        onUnfold={hasChildDisclosure ? onToggleChildAgents : undefined}
        rate={outputRate}
        cacheTimer={cacheCountdown}
      />
    ) : glass ? (
      <>
        {!hideIcon && (
          <span ref={logoTurn} className="inline-flex shrink-0">
            <SidebarInlineAgentCliIcon
              agentType={agent.agentType}
              status={null}
              tooltipLabel={cliTooltipLabel}
            />
          </span>
        )}
        {line}
        {rowBadges}
        <GlassLane
          signal={signal}
          count={hasChildDisclosure ? (childAgentCount ?? 0) : 0}
          folded={folded}
          onToggleChildAgents={hasChildDisclosure ? onToggleChildAgents : undefined}
          progress={presentation.progress}
          timestamp={timestamp}
        />
      </>
    ) : (
      <>
        {!isLineageChild && !child && (
          <span aria-hidden="true" className="w-[13px] shrink-0" data-worktree-agent-lead-slot="" />
        )}
        {!hideIcon && <SidebarInlineAgentCliIcon {...logo.icon} tooltipLabel={cliTooltipLabel} />}
        {line}
        {rowBadges}
        {logo.status ? (
          <SidebarLogoProgress status={logo.status} />
        ) : (
          <span
            data-sidebar-status=""
            className="inline-flex w-[13px] shrink-0 items-center justify-center"
          >
            {(child || dotState !== 'done' || isUnvisited) && stateDot}
          </span>
        )}
        {hasChildDisclosure ? (
          <DashboardAgentChildDisclosure
            childAgentCount={childAgentCount}
            childAgentsExpanded={childAgentsExpanded}
            onToggleChildAgents={onToggleChildAgents}
            collapsedState={collapsedChildAgentsState}
            variant="count-pill"
            timestamp={timestamp}
          />
        ) : (
          timestamp
        )}
      </>
    )

  const row = (
    <div
      draggable={false}
      className={cn(
        'compact-agent-row agent-disclosure-row group/compact-agent-row @container/agent-row min-w-0 cursor-pointer rounded-lg px-1.5 text-[12.5px] leading-tight',
        'text-muted-foreground worktree-agent-row-hover',
        hasChildDisclosure && 'worktree-agent-lineage-parent-row',
        isLineageChild && 'worktree-agent-lineage-child-row',
        'flex h-[30px] items-center gap-1.5',
        highlighted && 'bg-worktree-sidebar-accent',
        sendTargetStatus === 'sending' && 'cursor-progress opacity-75',
        sendTargetStatus === 'disabled' && 'cursor-default opacity-60'
      )}
      onClickCapture={sendTargetRow.onClickCapture}
      onClick={press}
      onMouseDown={(e) => {
        e.stopPropagation()
        sendTargetRow.onMouseDown(e)
      }}
      onPointerDown={(e) => e.stopPropagation()}
      {...glassRow.glassLogoHover(logoKey, agent.agentType, statusState)}
      onDragStart={(e) => e.stopPropagation()}
      data-workspace-agent-row=""
      {...menuTrigger}
      onKeyDown={
        glass && menuTrigger
          ? (event) =>
              navigateAgent(
                event,
                press,
                childAgentsExpanded,
                hasChildDisclosure ? onToggleChildAgents : undefined,
                menuTrigger.onKeyDown
              )
          : menuTrigger?.onKeyDown
      }
      data-glass-state={glass ? statusState : undefined}
      data-glass-row-key={glass && inTree ? glassRow.glassRowKey(agent.paneKey) : undefined}
      data-focused-agent-pane={highlighted ? 'true' : undefined}
      data-contains-focused-agent={hasFocusedDescendant && !highlighted ? 'true' : undefined}
      data-lineage-last-sibling={
        isLineageChild && agent.lineage?.isLastSibling ? 'true' : undefined
      }
      data-current={view?.current ? 'true' : undefined}
      aria-current={view?.current ? 'true' : undefined}
      aria-description={parentConversationDescription}
      data-agent-send-target={sendTargetStatus}
      role={agent.lineage ? 'treeitem' : undefined}
      aria-level={agent.lineage ? agent.lineage.depth + 1 : undefined}
      aria-expanded={hasChildDisclosure ? childAgentsExpanded : undefined}
      title={sendTargetDisabledReason}
    >
      {rowBody}
    </div>
  )
  return details ? (
    <SidebarChildDetails agent={agent} showModel={showModel} title={rowTitle}>
      {row}
    </SidebarChildDetails>
  ) : (
    row
  )
})
