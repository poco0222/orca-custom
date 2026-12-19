import React from 'react'
import { useWorktreeAgentExpansionState } from '../workspace-card/activity/worktree-card-agents-expansion-state'
import { slotTargetsFromAgentLines } from '../workspace-card/slots/worktree-card-slot-targets'
import type { TitleStatus } from '../workspace-card/surface/worktree-card-title-status'
import { GlassIdleTime, GlassSummaryButton, locateTarget, summariseTargets } from './glass-summary'

/**
 * A workspace row's tail in the glass tree. Open, its sessions speak for themselves (nothing here). Folded, it shows
 * the most urgent of its top-level sessions (question, alert, then the arc) with a count from two, and a click
 * expands it and locates the first; with nothing to say, when it last had activity.
 */
export function GlassWorkspaceSummary({
  status
}: {
  status: TitleStatus
}): React.JSX.Element | null {
  const expansion = useWorktreeAgentExpansionState(status.worktreeId, status.executionHostId)
  if (expansion.compactRootListExpanded) {
    return null
  }
  const lines = status.slotAgentSignals.lines.filter(
    ({ agent }) => !agent.childRow && (agent.lineage?.depth ?? 0) === 0
  )
  const summary = summariseTargets(
    slotTargetsFromAgentLines(
      status.worktreeId,
      { ...status.slotAgentSignals, lines },
      status.executionHostId
    )
  )
  return (
    <span data-glass-workspace-summary="">
      {summary ? (
        <GlassSummaryButton
          summary={summary}
          onPress={(event) => locateTarget(summary.list[0], event.currentTarget)}
        />
      ) : (
        <GlassIdleTime at={status.at} />
      )}
    </span>
  )
}
