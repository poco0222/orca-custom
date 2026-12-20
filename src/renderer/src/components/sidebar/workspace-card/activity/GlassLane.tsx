import { GlassStatus } from '@/components/agent/status/GlassStatus'
import type { AgentDotState } from '@/components/agent/status/AgentStateDot'
import { useTranslate } from '@/i18n/use-translate'
import { moveTreeFocus, parentItem } from '../../glass-tree/glass-tree-keyboard'
import { useGlassTreeMode } from '../../glass-tree/use-glass-tree-mode'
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
    const inGlassTree = Boolean(event.currentTarget.closest('[data-glass-tree]'))
    if (inGlassTree && !['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      // The glass tree is one path: up and down cross workspaces and projects.
      event.stopPropagation()
      event.preventDefault()
      moveTreeFocus(event.currentTarget, event.key)
      return
    }
    // On the parent row holding the selection's marker, → goes back to the current session (as in the draft).
    if (
      inGlassTree &&
      event.key === 'ArrowRight' &&
      event.currentTarget.hasAttribute('data-glass-holds-arc')
    ) {
      event.stopPropagation()
      event.preventDefault()
      event.currentTarget.dispatchEvent(new CustomEvent('glass-tree-locate', { bubbles: true }))
      return
    }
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
        const parentRow = event.currentTarget
          .closest('.worktree-agent-lineage-children')
          ?.closest('.compact-agent-expansion-grid')
          ?.parentElement?.querySelector<HTMLElement>('[data-glass-state]')
        if (parentRow) {
          parentRow.focus()
        } else if (inGlassTree) {
          // A top-level session goes up to its workspace.
          parentItem(event.currentTarget)?.focus()
        }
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
const URGENT = ['waiting', 'blocked', 'permission', 'failed']

/**
 * A row's status column in the glass tree. +N (its sub-agents) is always there and cross-fades with the status on the
 * fold clock: folded, it takes the status's place, or with an urgent signal (this row's own or a hidden sub-agent's)
 * it sits to the glyph's left as one tail. It only unfolds; it never switches the chat.
 */
export function GlassLane({
  signal,
  completion,
  count,
  folded,
  onToggleChildAgents,
  progress,
  timestamp
}: {
  signal: AgentDotState
  completion: React.ReactNode
  count: number
  folded: boolean
  onToggleChildAgents?: () => void
  progress?: number
  timestamp: React.ReactNode
}) {
  const t = useTranslate()
  const tree = useGlassTreeMode()
  if (!tree) {
    // Outside the tree's target (classic or v1 cards): the app's own lane, +N only while folded.
    return (
      <span data-glass-lane="">
        {onToggleChildAgents && folded && (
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
        {onToggleChildAgents && folded && !URGENT.includes(signal) ? null : (
          <GlassStatus state={signal} progress={progress} fallback={timestamp} beside />
        )}
      </span>
    )
  }
  const hasKids = count > 0 && Boolean(onToggleChildAgents)
  const shown = hasKids && folded
  const combo = shown && (URGENT.includes(signal) || Boolean(completion))
  const label = t('sidebar.expandChildren', 'Expand child agents · {{value0}}', { value0: count })
  return (
    <span data-glass-lane="" data-kids-folded={shown || undefined} data-combo={combo || undefined}>
      {hasKids && (
        <button
          type="button"
          data-glass-kids=""
          data-shown={shown ? 'true' : 'false'}
          tabIndex={-1}
          aria-hidden={shown ? undefined : true}
          aria-expanded={!folded}
          aria-label={label}
          title={label}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            if (!folded) {
              return
            }
            e.currentTarget
              .closest<HTMLElement>('[data-workspace-agent-row]')
              ?.focus({ preventScroll: true })
            onToggleChildAgents?.()
          }}
        >
          +{count > 99 ? '99' : count}
        </button>
      )}
      <span data-glass-lane-status="">
        {/* Folding swaps the row's own state for its children's: a new status, not a finished one (no completion). */}
        <GlassStatus
          key={shown ? 'kids' : 'own'}
          state={signal}
          completion={completion}
          progress={progress}
          fallback={timestamp}
          beside={!shown}
        />
      </span>
    </span>
  )
}
