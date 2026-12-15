import React, { useState, useCallback } from 'react'
import { cn } from '@/lib/class-names'
import {
  opensClaudeParentConversation,
  viewClaudeAgentFromRow
} from '@/lib/agent-session/navigation/claude-agent-row-view'
import { useClaudeAgentRowView } from './rows/use-claude-agent-row-view'
import { useAgentSendTargetRow } from './rows/use-agent-send-target-row'
import {
  AgentStateDot,
  agentStateLabel,
  agentStateProgressLabel,
  type AgentDotState
} from '@/components/agent/status/AgentStateDot'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { formatAgentTypeLabel } from '../../../../shared/agent-status/presentation/agent-type-label'
import {
  DashboardAgentLineageConnectors,
  SidebarInlineAgentCliIcon,
  SidebarInlineAgentDot
} from './rows/DashboardAgentChildDisclosure'
import { DashboardAgentRowMessage } from './rows/DashboardAgentRowMessage'
import { sidebarRowLogo } from '../sidebar/workspace-card/activity/SidebarAgentStatusLogo'
import { DashboardAgentRowTrailingControls } from './rows/DashboardAgentRowTrailingControls'
import { DashboardAgentRowToolStep } from './rows/DashboardAgentRowToolStep'
import { AGENT_ROW_TITLE_BESIDE_MODEL_CHIP } from './rows/agent-row-title-floor'
import { programStatusAttentionLine } from '../../../../shared/program-status/presentation'
import {
  agentRowToolInput,
  showsAgentToolPreview
} from '../../../../shared/agent-status/presentation/agent-row-tool-preview'
import { resolveRowProgramStatus } from '@/lib/program-status/agent-row-presentation'
import { agentRowStoppingLabel } from '@/lib/agent-status/presentation/agent-row-stopping-label'
import { formatCompactDuration } from '../../../../shared/agent-status/presentation/agent-row-decay-state'
import { agentStatusEvidenceObservedAt } from '../../../../shared/agent-status/contracts/agent-status-freshness'
import {
  agentRowDisplayDotState,
  agentRowDotState as asDotState
} from '../../../../shared/agent-row-dot-state'
import {
  agentMainAgentVerdict,
  agentVerdictDisplayMark
} from '../../../../shared/agent-status/lifecycle/agent-main-agent-verdict'
import { agentToolDisplayName } from '../../../../shared/agent-status/presentation/agent-tool-preview'
import type { DashboardAgentRow as DashboardAgentRowData } from './rows/dashboard-agent-row'
import { getAgentRowPrimaryText } from '../../../../shared/agent-status/presentation/agent-row-primary-text'
import {
  SidebarChildDetails,
  sidebarChildTitle
} from '@/components/sidebar/workspace-card/activity/SidebarChildDetails'
import { useAgentRowConversationNaming } from './rows/use-agent-row-conversation-name'
import { lastEnteredDoneAt } from './rows/agent-finished-timestamp'
import { agentChildRowMessageLine } from '@/components/agent/status/agent-child-row-text'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { useAgentRowMenuTrigger } from '@/components/sidebar/workspace-actions/context-menu/agent-row-menu-target'

function formatTimeAgo(ts: number, now: number, t: Translate = translate): string {
  const delta = now - ts
  if (delta < 60_000) {
    return t('auto.components.dashboard.DashboardAgentRow.justNow', 'just now')
  }
  return t('auto.components.dashboard.DashboardAgentRow.timeAgo', '{{duration}} ago', {
    duration: formatCompactDuration(delta)
  })
}

// A child row's silence is the model's, on the clock its compact row and the strip read.
// Worded here, not by shared agentNoUpdateLabel, so it is translated.
function rowNoUpdateLabel(agent: DashboardAgentRowData, now: number, t: Translate): string {
  const observedAt = agentStatusEvidenceObservedAt(
    agent.childRow ? { updatedAt: agent.childRow.recencyAt } : agent.entry
  )
  return t('auto.components.dashboard.DashboardAgentRow.noUpdateIn', 'No update in {{duration}}', {
    duration: formatCompactDuration(now - observedAt)
  })
}

function stateDotTooltipLabel(
  agent: DashboardAgentRowData,
  dotState: AgentDotState,
  now: number,
  t: Translate
): string {
  if (dotState === 'interrupted') {
    // Shared agentVerdictStatusLine's choice, translated: only a user Stop has its own wording.
    return agentVerdictDisplayMark(agent.entry) === 'interrupted' &&
      agentMainAgentVerdict(agent.entry) === 'cancellation'
      ? t('auto.components.dashboard.DashboardAgentRowMessage.1ec01cef03', 'Interrupted by user')
      : agentStateLabel(dotState, t)
  }
  // Report the observed silence; only the user knows whether a long build or download explains it.
  return dotState === 'unverifiable'
    ? rowNoUpdateLabel(agent, now, t)
    : agentStateLabel(dotState, t)
}

type Props = {
  showModel?: boolean
  agent: DashboardAgentRowData
  onDismiss: (paneKey: string) => void
  /** Navigate to this agent's tab; paneKey lets the caller mark-visit the exact clicked row. */
  onActivate: (tabId: string, paneKey: string) => void
  /** Why: injected from a parent so one shared tick re-renders every row's "Xm ago" (see hooks/use-now.ts), not a per-row interval. */
  now: number
  /** Why: bold prompt rides on the card's unvisited signal (shared with the workspace name), not per-agent state. */
  isUnvisited?: boolean
  /** Why: inline variant passes 'sm' so the dot isn't mistaken for the adjacent ~12px agent icon. */
  stateDotSize?: 'sm' | 'md'
  /** Why: inline-in-card variant drops the redundant chevron and identity glyph in its tighter layout. */
  hideIdentityIcon?: boolean
  hideExpand?: boolean
  /** Reuse the row's hover tint to show the focused terminal pane's agent. */
  isFocusedPane?: boolean
  hasFocusedDescendant?: boolean
  sidebarInline?: boolean
  // Why: inline-card orchestration rows can fold their child agents.
  childAgentCount?: number
  childAgentsExpanded?: boolean
  // Shown beside the collapsed count so hidden child work stays visible.
  collapsedChildAgentsState?: AgentDotState
  onToggleChildAgents?: () => void
  // Why: chevron indentation replaces fixed-offset lineage connector art.
  hideLineageConnectors?: boolean
  // Why: send-popover target mode makes row clicks send/no-op instead of navigating.
  sendTargetStatus?: 'eligible' | 'disabled' | 'sending'
  sendTargetDisabledReason?: string
  onSendTargetClick?: (paneKey: string) => void
}

const DashboardAgentRow = React.memo(function DashboardAgentRow({
  agent,
  showModel = true,
  onDismiss,
  onActivate,
  now,
  isUnvisited = false,
  stateDotSize = 'md',
  hideIdentityIcon = false,
  hideExpand = false,
  isFocusedPane = false,
  hasFocusedDescendant = false,
  sidebarInline = false,
  childAgentCount,
  childAgentsExpanded = false,
  collapsedChildAgentsState,
  onToggleChildAgents,
  hideLineageConnectors = false,
  sendTargetStatus,
  sendTargetDisabledReason,
  onSendTargetClick
}: Props) {
  const t = useTranslate()
  useUiLanguageRevision()
  const view = useClaudeAgentRowView(agent)
  const highlighted = view ? view.current && view.focused : isFocusedPane
  const hasChildDisclosure =
    typeof childAgentCount === 'number' &&
    childAgentCount > 0 &&
    typeof onToggleChildAgents === 'function'
  const [expanded, setExpanded] = useState(false)
  const handleToggleExpanded = useCallback(() => {
    setExpanded((prev) => !prev)
  }, [])
  // Why: stop propagation so the surrounding card's click handler can't override our tab activation.
  const handleActivate = useCallback(
    (e?: React.MouseEvent) => {
      e?.stopPropagation()
      onActivate(agent.tab.id, agent.activationPaneKey ?? agent.paneKey)
      void viewClaudeAgentFromRow(agent)
    },
    [onActivate, agent]
  )
  const menuTrigger = useAgentRowMenuTrigger(agent, handleActivate, sendTargetStatus)
  const sendTargetRow = useAgentSendTargetRow(agent.paneKey, sendTargetStatus, onSendTargetClick)
  const startedAt = agent.startedAt > 0 ? agent.startedAt : null
  const doneAt = lastEnteredDoneAt(agent)
  const { name: conversationName, userNamed, forked } = useAgentRowConversationNaming(agent)
  const prompt = conversationName ?? getAgentRowPrimaryText(agent.entry)
  // Why: prompt is '' when unknown, so fall back to the state label to keep the row labeled.
  const displayLabel =
    prompt ||
    agentStateLabel(
      agent.childRow?.displayState ?? asDotState(agent.state, agent.entry.workingMode),
      t
    )
  const model = agent.entry.model?.trim() ?? ''
  const isMonitoring = agent.state === 'working' && agent.entry.workingMode === 'monitoring'
  const isWorking = agent.state === 'working' && !isMonitoring
  // Show tool details only for working/approval waits; ended or monitoring turns have stale last-tool metadata.
  const stoppingLabel = agentRowStoppingLabel(agent.entry, agent.state, t)
  const showsTool = showsAgentToolPreview(agent.state) && !isMonitoring && stoppingLabel === null
  const { presentation, dotStateOverride } = resolveRowProgramStatus(agent)
  const toolName = showsTool ? agentToolDisplayName(agent.entry.toolName) : ''
  // Why the fallback: a hook-owned row without a tool line still shows what the program says it does.
  const toolInput = showsTool
    ? agentRowToolInput(agent.entry, agent.state) || presentation.message || ''
    : ''
  // Why: a child row's message line is the model's, so a child that ended without an outcome says so.
  const lastAssistantMessage = agent.childRow
    ? agentChildRowMessageLine(agent.childRow, t)
    : (agent.entry.lastAssistantMessage?.trim() ?? '')
  const isInterrupted = agentVerdictDisplayMark(agent.entry) === 'interrupted'
  const lineage = agent.lineage
  const isLineageChild = lineage?.depth === 1
  const details = sidebarInline && (isLineageChild || agent.childRow) && !sendTargetStatus
  const short =
    details && sidebarChildTitle(agent, displayLabel, Boolean(userNamed || forked), showModel)
  const lineageChildCount = lineage?.childCount ?? 0
  const participatesInLineage = isLineageChild || lineageChildCount > 0
  const showInlineModelChip = !sidebarInline && showModel && Boolean(model)
  const cliTooltipLabel = [formatAgentTypeLabel(agent.agentType), showModel ? model : '']
    .filter(Boolean)
    .join(' · ')
  const identityTitle =
    lineageChildCount > 0
      ? t(
          'auto.components.dashboard.DashboardAgentRow.dispatchedAgents',
          '{{agentType}} - dispatched {{count}} agents',
          {
            agentType: formatAgentTypeLabel(agent.agentType),
            count: lineageChildCount,
            defaultValue_one: '{{agentType}} - dispatched {{count}} agent'
          }
        )
      : [formatAgentTypeLabel(agent.agentType), model].filter(Boolean).join(' · ')
  const dotState: AgentDotState = dotStateOverride ?? agentRowDisplayDotState(agent)
  const dotStatusLabel = agentStateProgressLabel(
    dotState,
    presentation.progress,
    stateDotTooltipLabel(agent, dotState, now, t)
  )
  const dotTooltipLabel =
    isUnvisited && dotState === 'done'
      ? t('workspace.activity.unreadLabel', '{{status}} · Unread', { status: dotStatusLabel })
      : dotStatusLabel
  const noUpdateLabel = dotState === 'unverifiable' ? rowNoUpdateLabel(agent, now, t) : null
  const startedTimeAgo = startedAt !== null ? formatTimeAgo(startedAt, now, t) : null
  const doneTimeAgo = doneAt !== null ? formatTimeAgo(doneAt, now, t) : null
  const relativeTimestamp = noUpdateLabel ?? doneTimeAgo ?? startedTimeAgo
  const tsParts: string[] = [
    ...(noUpdateLabel ? [noUpdateLabel] : []),
    ...(startedTimeAgo !== null
      ? [
          t('auto.components.dashboard.DashboardAgentRow.startedAgo', 'started {{time}}', {
            time: startedTimeAgo
          })
        ]
      : []),
    ...(doneTimeAgo !== null
      ? [
          t('auto.components.dashboard.DashboardAgentRow.doneAgo', 'done {{time}}', {
            time: doneTimeAgo
          })
        ]
      : [])
  ]

  const titleParts = sendTargetDisabledReason ? [sendTargetDisabledReason, ...tsParts] : tsParts

  // Why: interpolate-size:allow-keywords is the only way to animate height to/from auto without measuring in JS; falls back to an instant swap where unsupported.
  const label = (
    <span
      className={cn(
        'block min-w-0 flex-1 overflow-hidden text-[11px] leading-snug',
        showInlineModelChip && AGENT_ROW_TITLE_BESIDE_MODEL_CHIP,
        'transition-[height] duration-200 ease-out [interpolate-size:allow-keywords]',
        expanded ? 'h-auto whitespace-pre-wrap break-words' : 'h-[1lh] truncate',
        isUnvisited ? 'font-semibold text-foreground' : 'font-normal text-muted-foreground',
        // Why: the selected-row fill washes out muted text — keep it readable.
        highlighted && !isUnvisited && 'text-foreground/90'
      )}
      title={details ? undefined : displayLabel}
    >
      {short && short.name && <span className="font-medium text-foreground">{short.name} · </span>}
      {short ? short.title : displayLabel}
    </span>
  )
  // Why: "+N" shows the hidden child count when collapsed; sidebarInline moves it into the unified count pill.
  const childCountBadge = !sidebarInline && hasChildDisclosure && !childAgentsExpanded && (
    <span className="inline-flex shrink-0 items-center gap-0.5 text-3xs font-normal leading-none text-muted-foreground/70 tabular-nums">
      {collapsedChildAgentsState && (
        <AgentStateDot state={collapsedChildAgentsState} size="sm" tooltipSide="right" />
      )}
      <span aria-hidden>+{childAgentCount}</span>
    </span>
  )

  const logo = sidebarRowLogo(agent, dotState, isUnvisited, dotTooltipLabel, hideIdentityIcon)
  const dot = (
    <SidebarInlineAgentDot
      state={dotState}
      size={stateDotSize}
      label={dotTooltipLabel}
      progress={presentation.progress}
      unread={isUnvisited}
    />
  )
  const row = (
    // Why: no role="button" — nested interactive children (buttons, tooltip triggers) would violate ARIA nesting rules.
    <div
      onClickCapture={sendTargetRow.onClickCapture}
      onMouseDown={sendTargetRow.onMouseDown}
      onClick={handleActivate}
      className={cn(
        // Why: named group scopes the X-reveal to this row, not every row in the card.
        'agent-disclosure-row group/agent-row relative flex flex-col',
        sidebarInline
          ? 'min-w-0 rounded-lg px-1.5 py-1'
          : cn('-ml-2 py-1 rounded-sm', isLineageChild ? 'pl-5 pr-2' : 'px-2'),
        // Why: hover wash stays softer than the enclosing card's highlight.
        'cursor-pointer worktree-agent-row-hover',
        hasChildDisclosure && 'worktree-agent-lineage-parent-row',
        isLineageChild && 'worktree-agent-lineage-child-row',
        sendTargetStatus === 'sending' && 'cursor-progress opacity-75',
        sendTargetStatus === 'disabled' && 'cursor-default opacity-60'
      )}
      data-workspace-agent-row=""
      data-sidebar-inline-agent-row={sidebarInline ? 'true' : undefined}
      {...menuTrigger}
      data-focused-agent-pane={highlighted ? 'true' : undefined}
      data-contains-focused-agent={hasFocusedDescendant && !highlighted ? 'true' : undefined}
      data-lineage-last-sibling={isLineageChild && lineage?.isLastSibling ? 'true' : undefined}
      data-current={view?.current ? 'true' : undefined}
      aria-current={view?.current ? 'true' : undefined}
      aria-description={
        opensClaudeParentConversation(agent)
          ? t('auto.lib.claudeAgentRowView.openParentConversation', 'Open parent conversation')
          : undefined
      }
      data-agent-send-target={sendTargetStatus}
      title={!details && titleParts.length > 0 ? titleParts.join(' • ') : undefined}
      role={participatesInLineage ? 'treeitem' : undefined}
      aria-level={participatesInLineage ? (lineage?.depth ?? 0) + 1 : undefined}
    >
      {!hideLineageConnectors ? (
        <DashboardAgentLineageConnectors
          lineageChildCount={lineageChildCount}
          isLineageChild={isLineageChild}
          isFirstSibling={lineage?.isFirstSibling}
          isLastSibling={lineage?.isLastSibling}
        />
      ) : null}
      <div className="flex items-center gap-1.5">
        {/* Sidebar keeps the CLI icon aligned with the child connector. */}
        {sidebarInline
          ? !isLineageChild && (
              <span data-worktree-agent-lead-slot="" className="w-[13px] shrink-0" aria-hidden />
            )
          : dot}
        {/* Why: subagent rows skip the icon — agentType holds a child's name, which AgentTypeIcon would draw as a misleading letter; nesting conveys identity. */}
        {logo.shown &&
          (sidebarInline ? (
            <SidebarInlineAgentCliIcon {...logo.icon} tooltipLabel={cliTooltipLabel} />
          ) : (
            <span className="inline-flex shrink-0" title={identityTitle}>
              <AgentTypeIcon agentType={agent.agentType} size={14} />
            </span>
          ))}
        {showInlineModelChip ? (
          // Why: title and chip split only what the fixed controls leave, so neither can push out the Send button.
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            {label}
            {childCountBadge}
            <span
              className="min-w-0 max-w-24 truncate font-mono text-3xs text-muted-foreground/70"
              title={model}
            >
              {model}
            </span>
          </span>
        ) : (
          <>
            {label}
            {childCountBadge}
          </>
        )}
        <DashboardAgentRowTrailingControls
          statusLogo={logo.status}
          sidebarStatus={
            sidebarInline && (agent.childRow || dotState !== 'done' || isUnvisited) && dot
          }
          paneKey={agent.paneKey}
          relativeTimestamp={relativeTimestamp}
          childAgentCount={childAgentCount}
          childAgentsExpanded={childAgentsExpanded}
          collapsedChildAgentsState={collapsedChildAgentsState}
          countPillDisclosure={sidebarInline}
          onToggleChildAgents={onToggleChildAgents}
          expanded={expanded}
          hideExpand={hideExpand}
          hideDismiss={agent.rowSource === 'subagent'}
          sendTargetStatus={sendTargetStatus}
          onDismiss={onDismiss}
          onToggleExpanded={handleToggleExpanded}
          onSendTargetClick={onSendTargetClick}
        />
      </div>
      <DashboardAgentRowToolStep
        expanded={expanded}
        showsTool={showsTool}
        reservesHeight={isWorking}
        toolName={toolName}
        toolInput={toolInput}
        statusLabel={
          stoppingLabel ??
          (presentation.attention ? programStatusAttentionLine(presentation.attention) : null) ??
          // A blocked row (auth) shows no tool line, so the program's block stands in for it.
          (agent.state === 'blocked' && agent.entry.programStatus?.state === 'blocked'
            ? programStatusAttentionLine({
                ...(agent.entry.programStatus.kind ? { kind: agent.entry.programStatus.kind } : {}),
                ...(presentation.message ? { message: presentation.message } : {})
              })
            : null)
        }
      />
      <DashboardAgentRowMessage
        expanded={expanded}
        isInterrupted={isInterrupted}
        stoppedByUser={agentMainAgentVerdict(agent.entry) === 'cancellation'}
        lastAssistantMessage={lastAssistantMessage}
      />
    </div>
  )
  const heading = short && short.name ? `${short.name} · ${short.title}` : displayLabel
  return details ? (
    <SidebarChildDetails agent={agent} showModel={showModel} title={heading}>
      {row}
    </SidebarChildDetails>
  ) : (
    row
  )
})

export default DashboardAgentRow
