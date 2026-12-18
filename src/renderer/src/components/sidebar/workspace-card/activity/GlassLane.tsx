import { GlassStatus } from '@/components/agent/status/GlassStatus'
import type { AgentDotState } from '@/components/agent/status/AgentStateDot'
import { useTranslate } from '@/i18n/use-translate'
export function navigateAgent(
  event: React.KeyboardEvent<HTMLElement>,
  press: () => void,
  childAgentsExpanded: boolean,
  onToggleChildAgents?: () => void,
  fallback?: React.KeyboardEventHandler<HTMLElement>
): void {
  if (event.currentTarget === event.target && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) {
      press()
    }
  } else if (
    event.target === event.currentTarget &&
    !event.altKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    ['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(event.key)
  ) {
    const tree = event.currentTarget.closest('[data-compact-agent-list]')
    if (!tree) {
      return
    }
    const rows = Array.from(tree.querySelectorAll<HTMLElement>('[data-glass-state]:not([inert] *)'))
    const index = rows.indexOf(event.currentTarget)
    const right = event.key === 'ArrowRight'
    event.stopPropagation()
    event.preventDefault()
    if (right || event.key === 'ArrowLeft') {
      if (onToggleChildAgents && right !== childAgentsExpanded) {
        onToggleChildAgents()
      } else if (right && onToggleChildAgents) {
        rows[index + 1]?.focus()
      } else if (!right) {
        event.currentTarget
          .closest('.worktree-agent-lineage-children')
          ?.closest('.compact-agent-expansion-grid')
          ?.parentElement?.querySelector<HTMLElement>('[data-glass-state]')
          ?.focus()
      }
    } else {
      rows[
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? rows.length - 1
            : index + (event.key === 'ArrowDown' ? 1 : -1)
      ]?.focus()
    }
  } else {
    fallback?.(event)
  }
}
export function GlassLane({
  signal,
  count,
  onToggleChildAgents,
  progress,
  timestamp
}: {
  signal: AgentDotState
  count: number
  onToggleChildAgents?: () => void
  progress?: number
  timestamp: React.ReactNode
}) {
  const t = useTranslate()
  return (
    <span data-glass-lane="">
      {onToggleChildAgents && (
        <button
          type="button"
          aria-expanded={false}
          aria-label={t('sidebar.expandChildren', 'Expand child agents · {{value0}}', {
            value0: count
          })}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            e.currentTarget
              .closest<HTMLElement>('[data-workspace-agent-row]')
              ?.focus({ preventScroll: true })
            onToggleChildAgents()
          }}
        >
          +{count > 99 ? '99+' : count}
        </button>
      )}
      {onToggleChildAgents &&
      !['waiting', 'blocked', 'permission', 'failed'].includes(signal) ? null : (
        <GlassStatus state={signal} progress={progress} fallback={timestamp} />
      )}
    </span>
  )
}
