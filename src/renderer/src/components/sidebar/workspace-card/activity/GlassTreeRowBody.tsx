import { CircleDashed } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { agentStateLabel, type AgentDotState } from '@/components/agent/status/AgentStateDot'
import { GlassStatus } from '@/components/agent/status/GlassStatus'
import type { AgentMarkKind } from '@/components/agent/status/mark/agent-mark'
import { agentMarkCorrection } from '@/components/agent/status/mark/agent-mark-label'
import { AgentMarkBadge } from '@/components/agent/status/mark/AgentMark'
import { SidebarInlineAgentCliIcon } from '@/components/dashboard/rows/DashboardAgentChildDisclosure'
import { ForkMarkedName } from '@/components/native-chat/fork/ForkMarkedName'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentType } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { SidebarLogoProgress } from './SidebarAgentStatusLogo'
import { treeTitleParts } from './tree-title-parts'
import './glass-tree-row.css'

const ATTENTION: readonly AgentDotState[] = ['waiting', 'blocked', 'permission']

export type GlassTreeRowBodyProps = {
  agentType: AgentType
  /** A provider sub-agent has no brand logo; its state glyph takes the logo's place. */
  hideIcon: boolean
  tooltipLabel: string
  state: AgentDotState
  /** What the logo wears; null for a state nobody can vouch for. */
  mark: AgentMarkKind | null
  stateLabel: string
  progress?: number
  /** The row's lead text, without the model; `forked` adds the fork mark. */
  title: string
  forked: boolean
  titleClassName: string
  hoverTitle?: string
  /** What else the row says about its state. */
  notice: string
  /** Null when models are not shown at all; an unknown model still keeps its column. */
  model: string | null
  time: { short: string; full: string } | null
  count: number
  folded: boolean
  /** The most urgent state among folded sub-agents. */
  hiddenState?: AgentDotState
  onUnfold?: () => void
  /** Output rate and cache countdown. */
  rate: ReactNode
  cacheTimer: ReactNode
}

/** A session row of the glass tree: logo and its mark, title +N, time, model, speed on one line. */
export function GlassTreeRowBody(props: GlassTreeRowBodyProps): React.JSX.Element {
  const { state, mark, notice, time, progress } = props
  const stateLabel = agentMarkCorrection(mark, state, useTranslate()) ?? props.stateLabel
  const unproven = state === 'unverifiable' || state === 'unconfirmed'
  const attention = ATTENTION.includes(state)
  // These marks say what the words would; the words move to the logo's tooltip.
  const quietNotice =
    !props.hideIcon &&
    (unproven || state === 'failed' || state === 'monitoring' || state === 'interrupted')
  const detail = [stateLabel, quietNotice && notice !== stateLabel ? notice : '', time?.full]
    .filter(Boolean)
    .join(' · ')
  return (
    <>
      {props.hideIcon ? (
        <span data-tree-logo="">
          <GlassStatus state={state} progress={progress} />
        </span>
      ) : (
        <span
          data-tree-logo=""
          data-tree-badge={unproven ? 'unproven' : undefined}
          data-agent-marked={mark ?? undefined}
        >
          <SidebarInlineAgentCliIcon
            agentType={props.agentType}
            status={null}
            tooltipLabel={props.tooltipLabel}
            tooltipDetail={detail}
          />
          {mark && <AgentMarkBadge kind={mark} />}
          {unproven && (
            <span data-tree-logo-badge="" aria-hidden>
              <CircleDashed size={12} aria-hidden />
            </span>
          )}
          <span className="sr-only">{stateLabel}</span>
        </span>
      )}
      <TitleArea {...props} notice={quietNotice ? '' : notice} />
      {!props.hideIcon && progress !== undefined && (state === 'working' || attention) && (
        <SidebarLogoProgress
          status={{
            state: attention ? 'attention' : 'running',
            label: stateLabel,
            progress
          }}
        />
      )}
      {props.cacheTimer}
      {/* Always present, filled or not, so the columns line up and nothing moves when a reading arrives. */}
      <span data-tree-time="" title={time?.full}>
        {time?.short}
      </span>
      {props.model !== null && (
        <span data-tree-model="" title={props.model || undefined}>
          {props.model}
        </span>
      )}
      <span data-tree-rate="">{props.rate}</span>
    </>
  )
}

function TitleArea({
  title,
  forked,
  titleClassName,
  hoverTitle,
  notice,
  count,
  folded,
  hiddenState,
  state,
  onUnfold
}: GlassTreeRowBodyProps): React.JSX.Element {
  const t = useTranslate()
  const { head, tail, wide } = useMemo(() => treeTitleParts(title), [title])
  const kidsText = onUnfold && folded && count > 0 ? `+${count > 99 ? '99' : count}` : ''
  // The row's own logo already asks; the count speaks up only for what is hidden below it.
  const urgent =
    kidsText && hiddenState && !ATTENTION.includes(state) && state !== 'failed'
      ? hiddenState === 'failed'
        ? 'failed'
        : ATTENTION.includes(hiddenState)
          ? 'pending'
          : undefined
      : undefined
  const expandLabel = t('sidebar.expandChildren', 'Expand child agents · {{value0}}', {
    value0: count
  })
  const kidsLabel =
    urgent && hiddenState ? `${expandLabel} · ${agentStateLabel(hiddenState, t)}` : expandLabel
  return (
    <span data-tree-title-area="" title={hoverTitle}>
      <span data-tree-title={wide && !forked ? 'wide' : ''} className={titleClassName}>
        {tail && (
          <span className="sr-only">{forked ? <ForkMarkedName name={title} /> : title}</span>
        )}
        <span
          data-tree-title-head=""
          dir={tail ? undefined : 'auto'}
          aria-hidden={tail ? true : undefined}
        >
          {forked ? <ForkMarkedName name={head} /> : head}
        </span>
        {tail && (
          <span data-tree-title-tail="" aria-hidden>
            {tail}
          </span>
        )}
      </span>
      {kidsText && (
        <button
          type="button"
          data-glass-kids=""
          data-shown="true"
          data-tree-hidden-state={urgent}
          tabIndex={-1}
          aria-expanded={false}
          aria-label={kidsLabel}
          title={kidsLabel}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            e.currentTarget
              .closest<HTMLElement>('[data-workspace-agent-row]')
              ?.focus({ preventScroll: true })
            onUnfold?.()
          }}
        >
          {kidsText}
        </button>
      )}
      {notice && <span data-tree-notice="">{notice}</span>}
    </span>
  )
}
