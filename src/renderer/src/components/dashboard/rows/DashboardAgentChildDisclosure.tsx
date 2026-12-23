import React, { useCallback } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { keepPaneFocusPressProps } from '@/lib/overlay-interaction/focus-keeping-press'
import { Button } from '@/components/ui/button'
import { AgentStateDot, type AgentDotState } from '@/components/agent/status/AgentStateDot'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import {
  SidebarAgentStatusLogo,
  sidebarWearsStar,
  type SidebarLogoStatus
} from '@/components/sidebar/workspace-card/activity/SidebarAgentStatusLogo'
import type { AgentType } from '../../../../../shared/agent-status/contracts/agent-status-types'

type Props = {
  childAgentCount?: number
  childAgentsExpanded: boolean
  onToggleChildAgents?: () => void
  timestamp?: React.ReactNode
  variant?: 'default' | 'count-pill'
  collapsedState?: AgentDotState
}

export function DashboardAgentChildDisclosure({
  childAgentCount,
  childAgentsExpanded,
  onToggleChildAgents,
  timestamp,
  variant = 'default',
  collapsedState
}: Props) {
  const t = useTranslate()
  const hasChildDisclosure =
    typeof childAgentCount === 'number' &&
    childAgentCount > 0 &&
    typeof onToggleChildAgents === 'function'
  const handleToggleChildren = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault()
      e.stopPropagation()
      onToggleChildAgents?.()
    },
    [onToggleChildAgents]
  )
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    keepPaneFocusPressProps.onMouseDown(e)
    e.stopPropagation()
  }, [])
  const stopKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.stopPropagation()
    }
  }, [])

  if (!hasChildDisclosure) {
    return null
  }

  const ariaLabel = childAgentsExpanded
    ? t(
        'auto.components.dashboard.DashboardAgentChildDisclosure.hideChildAgents',
        'Hide {{count}} child agents',
        { count: childAgentCount, defaultValue_one: 'Hide {{count}} child agent' }
      )
    : t(
        'auto.components.dashboard.DashboardAgentChildDisclosure.showChildAgents',
        'Show {{count}} child agents',
        { count: childAgentCount, defaultValue_one: 'Show {{count}} child agent' }
      )

  if (variant === 'count-pill') {
    return (
      <button
        type="button"
        {...keepPaneFocusPressProps}
        onClick={handleToggleChildren}
        onMouseDown={handleMouseDown}
        onPointerDown={(event) => event.stopPropagation()}
        onKeyDown={stopKeyDown}
        data-agent-child-disclosure-button=""
        data-agent-count-pill=""
        aria-label={ariaLabel}
        title={ariaLabel}
        aria-expanded={childAgentsExpanded}
        className="worktree-agent-count-pill inline-flex h-[22px] min-w-10 shrink-0 items-center justify-center gap-0.5 rounded-full px-1 text-[11px] font-medium leading-none tabular-nums text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-worktree-sidebar-ring"
      >
        <span>{childAgentCount}</span>
        {!childAgentsExpanded && collapsedState ? (
          <AgentStateDot state={collapsedState} size="sm" tooltipSide="right" />
        ) : null}
        <ChevronDown
          className={cn(
            'size-2.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none',
            !childAgentsExpanded && '-rotate-90'
          )}
          aria-hidden
        />
      </button>
    )
  }

  return (
    <span
      className="agent-child-disclosure relative inline-grid min-w-5 shrink-0 items-center justify-items-end"
      data-expanded={childAgentsExpanded}
    >
      <span
        className="agent-child-disclosure-time col-start-1 row-start-1 pointer-events-none flex"
        aria-hidden
      >
        {timestamp}
      </span>
      {/* Why: align the 12px icon with adjacent row icons while keeping its 24px hit target. */}
      <Button
        variant="ghost"
        size="icon-xs"
        type="button"
        {...keepPaneFocusPressProps}
        onClick={handleToggleChildren}
        onMouseDown={handleMouseDown}
        onPointerDown={(event) => event.stopPropagation()}
        onKeyDown={stopKeyDown}
        data-agent-child-disclosure-button=""
        className="col-start-1 row-start-1 -mr-1.5"
        aria-label={ariaLabel}
        aria-expanded={childAgentsExpanded}
      >
        <ChevronDown
          className={cn(
            'size-3 transition-transform duration-150',
            !childAgentsExpanded && '-rotate-90'
          )}
          aria-hidden
        />
      </Button>
    </span>
  )
}

export function SidebarInlineAgentCliIcon({
  agentType,
  tooltipLabel,
  tooltipDetail,
  status
}: {
  agentType: AgentType
  tooltipLabel: string
  /** A quieter second line. */
  tooltipDetail?: string
  /** When set, the logo itself shows the row's state and the label names it. */
  status?: SidebarLogoStatus | null
}) {
  const label = status ? `${tooltipLabel} · ${status.label}` : tooltipLabel
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* Why: empty title suppresses any ancestor row title so hovering the CLI icon shows one tooltip. */}
        <span
          className="worktree-agent-cli-icon inline-flex size-4 shrink-0 items-center justify-center"
          data-cli-agent-type={agentType}
          title=""
          {...(status ? { role: 'img', 'aria-label': label } : {})}
        >
          {status || sidebarWearsStar(agentType) ? (
            <SidebarAgentStatusLogo agentType={agentType} state={status?.state ?? 'idle'} />
          ) : (
            <AgentTypeIcon agentType={agentType} size={15} />
          )}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
        {tooltipDetail && <div className="opacity-70">{tooltipDetail}</div>}
      </TooltipContent>
    </Tooltip>
  )
}

export function SidebarInlineAgentDot({
  state,
  size,
  label,
  progress,
  unread
}: {
  state: AgentDotState
  size: 'sm' | 'md'
  label: string
  progress?: number | null
  unread?: boolean
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className="inline-flex shrink-0 items-center justify-center"
          aria-label={label}
          title=""
        >
          <AgentStateDot
            state={state}
            size={size}
            title={null}
            progress={progress ?? undefined}
            unread={unread}
          />
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export function DashboardAgentLineageConnectors({
  lineageChildCount,
  isLineageChild,
  isFirstSibling,
  isLastSibling
}: {
  lineageChildCount: number
  isLineageChild: boolean
  isFirstSibling?: boolean
  isLastSibling?: boolean
}) {
  return (
    <>
      {lineageChildCount > 0 ? (
        <span
          aria-hidden
          data-agent-lineage-parent-connector
          className="pointer-events-none absolute bottom-[-0.75rem] left-[13px] top-[1.05rem] border-l-[1.5px] border-muted-foreground/45 dark:border-muted-foreground/35"
        />
      ) : null}
      {isLineageChild ? (
        <span
          aria-hidden
          data-agent-lineage-connector={isLastSibling === false ? 'branch' : 'last'}
          className="pointer-events-none absolute bottom-[-1px] left-[13px] top-[-1px] w-3"
        >
          <span
            className={cn(
              'absolute left-0 border-l-[1.5px] border-muted-foreground/45 dark:border-muted-foreground/35',
              isFirstSibling ? 'top-[-0.9rem]' : 'top-[-1px]',
              isLastSibling
                ? isFirstSibling
                  ? 'h-[1.6rem]'
                  : 'h-[calc(0.7rem+1px)]'
                : 'bottom-[-1px]'
            )}
          />
          <span className="absolute left-0 top-[0.7rem] w-1.5 border-t-[1.5px] border-muted-foreground/45 dark:border-muted-foreground/35" />
        </span>
      ) : null}
    </>
  )
}
