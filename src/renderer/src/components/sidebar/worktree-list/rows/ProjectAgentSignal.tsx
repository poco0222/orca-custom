import { recomputeOn } from '@/lib/recompute-on'
import { useCallback, useRef, useSyncExternalStore } from 'react'
import { useAppStoreEntry, useAppStoreKey } from '@/store/use-app-store-keys'
import { useAppStateView } from '@/store/retained-views/app-state-view'
import { GlassStatus } from '@/components/agent/status/GlassStatus'
import { useGlassTheme } from '@/lib/glass-theme'
import { useTranslate } from '@/i18n/use-translate'
import { getSharedWorktreeAgentRowsSelector } from '../../workspace-card/activity/worktree-agent-rows-projection'
import { buildSlotAgentSignals } from '../../workspace-card/slots/worktree-card-slot-agent-signals'
import {
  openSlotTarget,
  slotTargetsFromAgentLines
} from '../../workspace-card/slots/worktree-card-slot-targets'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'

type Props = { repoId: string; hostId?: ExecutionHostId; collapsed: boolean; expand: () => void }
export function ProjectAgentSignal(props: Props) {
  return useGlassTheme() ? <ProjectSignals {...props} /> : null
}
function ProjectSignals({ repoId, hostId, collapsed, expand }: Props) {
  const worktrees = useAppStoreEntry('worktreesByRepo', repoId)
  const projection = useAppStoreKey('agentStatusByPaneKey', (s) => s.projection)
  const view = useAppStateView()
  const t = useTranslate()
  const last = useRef(-1)
  const subscribe = useCallback(
    (notify: () => void) => {
      const stops = worktrees?.map((w) => projection.subscribe(`list\0${w.id}`, notify))
      return () => stops?.forEach((stop) => stop())
    },
    [projection, worktrees]
  )
  const snapshot = () => worktrees?.map((w) => projection.revision(w.id)).join(',')
  const revision = useSyncExternalStore(subscribe, snapshot, snapshot)
  const targets = recomputeOn(
    [revision],
    () =>
      worktrees?.flatMap((w) => {
        if (hostId && (w.hostId ?? 'local') !== hostId) {
          return []
        }
        const rows = getSharedWorktreeAgentRowsSelector(w.id, w.hostId)(view.getState())
        return slotTargetsFromAgentLines(w.id, buildSlotAgentSignals(rows, []), w.hostId)
      }) ?? []
  )
  const kind = targets.some((x) => x.kind === 'needs')
    ? 'needs'
    : targets.some((x) => x.kind === 'failed')
      ? 'failed'
      : 'working'
  const matches = targets.filter((x) => x.kind === kind)
  if (!matches.length || (!collapsed && kind !== 'needs')) {
    return null
  }
  const label = t('sidebar.nextAgentSignal', 'Go to next agent · {{value0}}', {
    value0: matches.length
  })
  return (
    <button
      type="button"
      data-repo-header-action=""
      data-project-signal=""
      aria-label={label}
      title={label}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        last.current = (last.current + 1) % matches.length
        const target = matches[last.current]
        if (collapsed) {
          expand()
        }
        openSlotTarget(target)
      }}
    >
      <GlassStatus state={kind === 'needs' ? 'waiting' : kind} count={matches.length} />
    </button>
  )
}
