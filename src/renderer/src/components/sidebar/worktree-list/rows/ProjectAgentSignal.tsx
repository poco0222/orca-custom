import { recomputeOn } from '@/lib/recompute-on'
import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useAppStateView } from '@/store/retained-views/app-state-view'
import { useGlassTreeMode } from '../../glass-tree/use-glass-tree-mode'
import { useTranslate } from '@/i18n/use-translate'
import { getSharedWorktreeAgentRowsSelector } from '../../workspace-card/activity/worktree-agent-rows-projection'
import { buildSlotAgentSignals } from '../../workspace-card/slots/worktree-card-slot-agent-signals'
import {
  slotTargetsFromAgentLines,
  type SlotTarget
} from '../../workspace-card/slots/worktree-card-slot-targets'
import {
  GlassIdleTime,
  GlassSummaryButton,
  locateTarget,
  summariseTargets
} from '../../glass-tree/glass-summary'

/** Where each project's pending rotation is, by host and project, so it never restarts on a remount. */
const pendingCursor = new Map<string, number>()
import { useRepoMap } from '@/store/repos/use-repository-catalog'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { GroupHeaderRow } from '../../../../../../shared/sidebar-list/row-types'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { glassHeaderData, headerWorktrees, shownHosts } from '../../glass-tree/glass-header-data'
export { glassHeaderData }
export { ProjectHeaderFace } from './ProjectHeaderFace'

type Header = Pick<GroupHeaderRow, 'hostId' | 'hostRepos' | 'repoIds'> & { repo: Repo }
type Props = { header: Header; collapsed: boolean; expand: () => void }
export function ProjectAgentSignal(props: Props) {
  return useGlassTreeMode() ? <ProjectSignals {...props} /> : null
}
function ProjectSignals({ header, collapsed, expand }: Props) {
  const repos = useRepoMap()
  const repoList = useAppStoreKey('repos')
  const hosts = shownHosts(header)?.join('\u0001') ?? null
  // Every member registration, each workspace on the host it really runs on: its own host's registration first
  // (the same repo id can be registered on several hosts), else the one the map kept, as the sidebar feed does.
  const sourceKey = (header.repoIds ?? [header.repo.id]).join('\u0002')
  const shape = useAppStoreKey('worktreesByRepo', (byRepo) =>
    sourceKey
      .split('\u0002')
      .map((id) =>
        (byRepo[id] ?? []).map((w) => `${w.id}:${w.hostId ?? ''}:${w.isArchived ? 1 : 0}`).join(',')
      )
      .join('|')
  )
  const projection = useAppStoreKey('agentStatusByPaneKey', (s) => s.projection)
  const view = useAppStateView()
  const t = useTranslate()
  const worktrees = useMemo(
    () =>
      shape === null
        ? []
        : headerWorktrees(
            sourceKey.split('\u0002'),
            hosts?.split('\u0001') ?? null,
            selectWorktreesByRepo(view.getState()),
            repoList,
            repos
          ),
    [shape, sourceKey, hosts, repos, repoList, view]
  )
  const subscribe = useCallback(
    (notify: () => void) => {
      const stops = worktrees.map((w) => projection.subscribe(`list\0${w.id}`, notify))
      return () => stops.forEach((stop) => stop())
    },
    [projection, worktrees]
  )
  const snapshot = () => worktrees.map((w) => projection.revision(w.id)).join(',')
  const revision = useSyncExternalStore(subscribe, snapshot, snapshot)
  // Top-level sessions of the project's live (unarchived) workspaces; sub-agents speak through their parent rows
  // (V10 counts top-level sessions only). One pass gives both the targets and the newest activity for an idle fold.
  const { targets, latest } = recomputeOn([revision, worktrees], () => {
    const out: SlotTarget[] = []
    let newest: number | null = null
    for (const w of worktrees) {
      const rows = getSharedWorktreeAgentRowsSelector(
        w.id,
        w.host
      )(view.getState()).filter((row) => !row.childRow && (row.lineage?.depth ?? 0) === 0)
      const signals = buildSlotAgentSignals(rows, [])
      out.push(...slotTargetsFromAgentLines(w.id, signals, w.host))
      for (const { signal } of signals.lines) {
        if (signal.at !== null && (newest === null || signal.at > newest)) {
          newest = signal.at
        }
      }
    }
    return { targets: out, latest: newest }
  })
  const summary = summariseTargets(targets)
  const pending = targets.filter((x) => x.kind === 'needs')
  const cursorKey = `${hosts ?? ''}\u0003${sourceKey}`
  if (!collapsed) {
    // Open: only what waits for you, one click per item in turn; the cursor survives this header unmounting.
    if (!pending.length) {
      return null
    }
    const label =
      pending.length > 1
        ? t(
            'sidebar.glassProjectPendingCycle',
            '{{value0}} waiting for you · click to go to each',
            {
              value0: pending.length
            }
          )
        : t('sidebar.glassProjectPendingOne', '1 waiting for you · click to go to it')
    return (
      <span data-repo-header-action="" data-project-signal="">
        <GlassSummaryButton
          summary={{ kind: 'needs', list: pending }}
          label={label}
          onPress={(event) => {
            const n = pendingCursor.get(cursorKey) ?? 0
            pendingCursor.set(cursorKey, n + 1)
            locateTarget(pending[n % pending.length], event.currentTarget)
          }}
        />
      </span>
    )
  }
  if (!summary) {
    // Folded and quiet: when the project last had activity. None at all (only terminals, or no workspace): nothing,
    // so the header carries no signal and its actions keep their own place.
    if (latest === null) {
      return null
    }
    return (
      <span data-repo-header-action="" data-project-signal="" data-glass-idle="">
        <GlassIdleTime at={latest} />
      </span>
    )
  }
  return (
    <span data-repo-header-action="" data-project-signal="">
      <GlassSummaryButton
        summary={summary}
        onPress={(event) => {
          // Folded: expand the project and locate the first item.
          expand()
          locateTarget(summary.list[0], event.currentTarget)
        }}
      />
    </span>
  )
}
