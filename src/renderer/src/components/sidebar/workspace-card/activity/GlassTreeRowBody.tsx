import { Activity, CircleAlert, CircleCheck, CircleDashed } from 'lucide-react'
import { useRef, type ReactNode } from 'react'
import { AgentQuestionIcon } from '@/components/agent/status/AgentQuestionIcon'
import { agentStateLabel, type AgentDotState } from '@/components/agent/status/AgentStateDot'
import { GlassStatus } from '@/components/agent/status/GlassStatus'
import { SidebarInlineAgentCliIcon } from '@/components/dashboard/rows/DashboardAgentChildDisclosure'
import { ForkMarkedName } from '@/components/native-chat/fork/ForkMarkedName'
import { forkMarkedNameText } from '@/components/native-chat/fork/fork-marked-name-text'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentType } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { SidebarLogoProgress } from './SidebarAgentStatusLogo'
import { useTreeLogoSpin } from './use-tree-logo-spin'
import { useTreeTitleFit } from './use-tree-title-fit'
import './glass-tree-row.css'

const BADGE_PX = 12
type Badge = 'question' | 'alert' | 'check' | 'activity' | 'dashed'

const ATTENTION: readonly AgentDotState[] = ['waiting', 'blocked', 'permission']

function badgeFor(state: AgentDotState, unread: boolean): Badge | null {
  switch (state) {
    case 'waiting':
    case 'blocked':
    case 'permission':
      return 'question'
    case 'failed':
      return 'alert'
    case 'monitoring':
      return 'activity'
    case 'unverifiable':
    case 'unconfirmed':
      return 'dashed'
    case 'done':
      return unread ? 'check' : null
    case 'working':
    case 'interrupted':
    case 'idle':
      return null
  }
}

function BadgeGlyph({ badge }: { badge: Badge }): React.JSX.Element {
  switch (badge) {
    case 'question':
      return <AgentQuestionIcon size={BADGE_PX} />
    case 'alert':
      return <CircleAlert size={BADGE_PX} aria-hidden />
    case 'check':
      return <CircleCheck size={BADGE_PX} aria-hidden />
    case 'activity':
      return <Activity size={BADGE_PX} aria-hidden />
    case 'dashed':
      return <CircleDashed size={BADGE_PX} aria-hidden />
  }
}

export type GlassTreeRowBodyProps = {
  agentType: AgentType
  /** A provider sub-agent has no brand logo; its state glyph takes the logo's place. */
  hideIcon: boolean
  tooltipLabel: string
  state: AgentDotState
  stateLabel: string
  unread: boolean
  progress?: number
  /** The row's lead text, without the model; `forked` adds the fork mark. */
  title: string
  forked: boolean
  titleClassName: string
  hoverTitle?: string
  /** What else the row says about its state. */
  notice: string
  model: string
  time: string | null
  count: number
  folded: boolean
  /** The most urgent state among folded sub-agents. */
  hiddenState?: AgentDotState
  onUnfold?: () => void
  /** Output rate and cache countdown. */
  rate: ReactNode
  cacheTimer: ReactNode
}

/** A session row of the glass tree: logo (turning, badge), title +N, time, model, speed on one line. */
export function GlassTreeRowBody(props: GlassTreeRowBodyProps): React.JSX.Element {
  const { state, unread, notice, time, progress } = props
  const running = state === 'working' || state === 'monitoring'
  const logo = useTreeLogoSpin(running && !props.hideIcon, props.agentType)
  const badge = props.hideIcon ? null : badgeFor(state, unread)
  const attention = ATTENTION.includes(state)
  // These badges say what the words would; the words move to the logo's tooltip.
  const quietNotice = badge !== null && badge !== 'question' && badge !== 'check'
  const detail = [props.stateLabel, quietNotice && notice !== props.stateLabel ? notice : '', time]
    .filter(Boolean)
    .join(' · ')
  return (
    <>
      {props.hideIcon ? (
        <span data-tree-logo="">
          <GlassStatus state={state} progress={progress} />
        </span>
      ) : (
        <span ref={logo} data-tree-logo="" data-tree-badge={badge ?? undefined}>
          <SidebarInlineAgentCliIcon
            agentType={props.agentType}
            status={null}
            tooltipLabel={props.tooltipLabel}
            tooltipDetail={detail}
          />
          {badge && (
            <span data-tree-logo-badge={badge} aria-hidden>
              <BadgeGlyph badge={badge} />
            </span>
          )}
          <span className="sr-only">{props.stateLabel}</span>
        </span>
      )}
      <TitleArea {...props} notice={quietNotice ? '' : notice} />
      {!props.hideIcon && progress !== undefined && (state === 'working' || attention) && (
        <SidebarLogoProgress
          status={{
            state: attention ? 'attention' : 'running',
            label: props.stateLabel,
            progress
          }}
        />
      )}
      {props.cacheTimer}
      {props.model && <span data-tree-model="">{props.model}</span>}
      {props.rate}
    </>
  )
}

function TitleArea({
  title,
  forked,
  titleClassName,
  hoverTitle,
  notice,
  time,
  unread,
  count,
  folded,
  hiddenState,
  state,
  onUnfold
}: GlassTreeRowBodyProps): React.JSX.Element {
  const t = useTranslate()
  const area = useRef<HTMLSpanElement>(null)
  const line = useRef<HTMLSpanElement>(null)
  const kids = useRef<HTMLButtonElement>(null)
  const clock = useRef<HTMLSpanElement>(null)
  const kidsText = onUnfold && folded && count > 0 ? `+${count > 99 ? '99' : count}` : ''
  const { cut, showTime } = useTreeTitleFit(
    { area, title: line, kids, time: clock },
    {
      title,
      mark: forked ? forkMarkedNameText(t, '') : '',
      time: time ?? '',
      kids: kidsText,
      unread
    }
  )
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
  const shown = cut ?? title
  return (
    <span ref={area} data-tree-title-area="" title={hoverTitle}>
      <span ref={line} data-tree-title="" className={titleClassName}>
        {cut !== null && <span className="sr-only">{title}</span>}
        <span aria-hidden={cut !== null || undefined}>
          {forked ? <ForkMarkedName name={shown} /> : shown}
        </span>
      </span>
      {kidsText && (
        <button
          ref={kids}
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
      {time && (
        <span ref={clock} data-tree-time="" hidden={!showTime}>
          {time}
        </span>
      )}
    </span>
  )
}
