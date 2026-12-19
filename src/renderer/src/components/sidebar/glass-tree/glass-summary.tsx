import React from 'react'
import { GlassStatus } from '@/components/agent/status/GlassStatus'
import { formatUiShortTimeAgo } from '@/i18n/short-time-ago'
import { useNow } from '@/lib/window-activity/use-now'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { openSlotTarget, type SlotTarget } from '../workspace-card/slots/worktree-card-slot-targets'

// Summaries for folded projects and workspaces, after the V10 draft: the rows' own solid glyph (question, alert or
// arc) with a small count from two (9+); priority follows the app's rollup (a pending question, then a failure, then
// work). A click expands the path to the first item and locates it (focus, selection, scroll). With nothing to say,
// a folded group shows when it last had activity.

export type GlassSummaryKind = 'needs' | 'failed' | 'working'
export type GlassSummary = { kind: GlassSummaryKind; list: SlotTarget[] }

export function summariseTargets(targets: readonly SlotTarget[]): GlassSummary | null {
  for (const kind of ['needs', 'failed', 'working'] as const) {
    const list = targets.filter(
      (target) => target.kind === kind && !(kind === 'working' && target.monitoring)
    )
    if (list.length) {
      return { kind, list }
    }
  }
  return null
}

/** The newest activity among the targets' rows (for an idle group's time). */
export function latestAt(targets: readonly SlotTarget[]): number | null {
  let at: number | null = null
  for (const target of targets) {
    if (target.at !== null && (at === null || target.at > at)) {
      at = target.at
    }
  }
  return at
}

// A Claude sub-agent without a pane of its own carries a synthetic key under its parent's pane; it opens through the
// real parent pane (its own row stays the selection's subject through the app's focus rules).
const SUBAGENT_MARK = '\u0000subagent:'
function activationTarget(target: SlotTarget): SlotTarget {
  const at = target.paneKey?.indexOf(SUBAGENT_MARK) ?? -1
  return at > 0 && target.paneKey ? { ...target, paneKey: target.paneKey.slice(0, at) } : target
}

/** Open one item and bring its row into view along the whole path (project, workspace, folded parent). */
export function locateTarget(target: SlotTarget, from: Element | null): void {
  const content = from
    ?.closest('[data-worktree-sidebar-container]')
    ?.querySelector('[data-worktree-sidebar-content]')
  openSlotTarget(activationTarget(target))
  if (!content) {
    return
  }
  // The activation commits first; the tree layer then opens what is still folded and focuses the row.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => content.dispatchEvent(new CustomEvent('glass-tree-locate')))
  )
}

export function GlassSummaryButton({
  summary,
  onPress,
  label
}: {
  summary: GlassSummary
  onPress: (event: React.MouseEvent<HTMLButtonElement>) => void
  label?: string
}): React.JSX.Element {
  const t = useTranslate()
  const value0 = summary.list.length
  const text =
    label ??
    (summary.kind === 'needs'
      ? t('sidebar.glassSummaryNeeds', '{{value0}} waiting for you · expand and locate', { value0 })
      : summary.kind === 'failed'
        ? t('sidebar.glassSummaryFailed', '{{value0}} failed · expand and locate', { value0 })
        : t('sidebar.glassSummaryWorking', '{{value0}} running · expand and locate', { value0 }))
  return (
    <button
      type="button"
      data-glass-summary={summary.kind}
      aria-label={text}
      title={text}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        onPress(event)
      }}
    >
      <GlassStatus
        state={summary.kind === 'needs' ? 'waiting' : summary.kind}
        count={summary.list.length}
      />
    </button>
  )
}

export function GlassIdleTime({ at }: { at: number | null }): React.JSX.Element | null {
  const now = useNow(30_000, at !== null)
  const locale = useIntlLocale()
  if (at === null) {
    return null
  }
  return <span data-glass-idle-time="">{formatUiShortTimeAgo(at, locale, now)}</span>
}
