import { recomputeOn } from '@/lib/recompute-on'
import React, { useCallback, useMemo, useSyncExternalStore } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useAppStateView } from '@/store/retained-views/app-state-view'
import { useRepoMap } from '@/store/repos/use-repository-catalog'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { GroupHeaderRow } from '../../../../../../shared/sidebar-list/row-types'
import { getSharedWorktreeAgentRowsSelector } from '../../workspace-card/activity/worktree-agent-rows-projection'
import { selectAgentRowsUnread } from '../../workspace-card/activity/worktree-card-agent-ack-inputs'
import { buildSlotAgentSignals } from '../../workspace-card/slots/worktree-card-slot-agent-signals'
import { headerWorktrees, shownHosts } from '../../glass-tree/glass-header-data'
import { SidebarFace } from '../../faces/SidebarFace'
import { faceIndex, faceIndexes, type FaceEntry } from '../../faces/face-index'

type Header = Pick<GroupHeaderRow, 'hostId' | 'hostRepos' | 'repoIds'> & { repo: Repo }

// Every header shares one entry list per repos snapshot, so faceIndexes resolves the catalog once.
const entriesByRepos = new WeakMap<readonly Repo[], readonly FaceEntry[]>()
export function projectFaceEntries(repos: readonly Repo[]): readonly FaceEntry[] {
  let entries = entriesByRepos.get(repos)
  if (!entries) {
    entries = repos.map((repo) => ({ id: repo.id, time: repo.addedAt }))
    entriesByRepos.set(repos, entries)
  }
  return entries
}

const LIVE_KINDS = new Set(['needs', 'failed', 'unread', 'working'])

/**
 * Whether anything in the project is moving or waiting: an unread workspace, or any agent in it, sub-agents
 * included, working, monitoring, unread, needing you or failed. Read from the store, so it holds folded or
 * open and whether or not the workspace rows are on screen.
 */
function useProjectLive(header: Header): boolean {
  const repos = useRepoMap()
  const repoList = useAppStoreKey('repos')
  const hosts = shownHosts(header)?.join('\u0001') ?? null
  const sourceKey = (header.repoIds ?? [header.repo.id]).join('\u0002')
  const shape = useAppStoreKey('worktreesByRepo', (byRepo) =>
    sourceKey
      .split('\u0002')
      .map((id) =>
        (byRepo[id] ?? [])
          .map((w) => `${w.id}:${w.hostId ?? ''}:${w.isArchived ? 1 : 0}${w.isUnread ? 1 : 0}`)
          .join(',')
      )
      .join('|')
  )
  const projection = useAppStoreKey('agentStatusByPaneKey', (s) => s.projection)
  const view = useAppStateView()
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
  const snapshot = (): string => worktrees.map((w) => projection.revision(w.id)).join(',')
  const revision = useSyncExternalStore(subscribe, snapshot, snapshot)
  // Only this project's agents' acknowledgements, so another project's reads do not re-render this header.
  const paneKeys = recomputeOn([revision, worktrees], () =>
    worktrees.flatMap((w) =>
      getSharedWorktreeAgentRowsSelector(w.id, w.host)(view.getState()).map((row) => row.paneKey)
    )
  )
  const acknowledged = useAppStoreKey('acknowledgedAgentsByPaneKey', (ack) =>
    paneKeys.map((key) => ack[key] ?? '').join(',')
  )
  return recomputeOn([revision, worktrees, acknowledged, shape], () => {
    const state = view.getState()
    const byRepo = selectWorktreesByRepo(state)
    const unreadIds = new Set(
      sourceKey
        .split('\u0002')
        .flatMap((id) => (byRepo[id] ?? []).filter((w) => w.isUnread).map((w) => w.id))
    )
    for (const w of worktrees) {
      if (unreadIds.has(w.id)) {
        return true
      }
      const rows = getSharedWorktreeAgentRowsSelector(w.id, w.host)(state)
      if (rows.length === 0) {
        continue
      }
      const signals = buildSlotAgentSignals(rows, selectAgentRowsUnread(state, rows))
      if (signals.allSignals.some((signal) => LIVE_KINDS.has(signal.kind))) {
        return true
      }
    }
    return false
  })
}

/** The project's Winkfold Blocks face in place of the default mark when no icon was picked by hand; the 18px
 *  face overhangs its centered 16px slot by 1px each side, so the title does not move. */
export function ProjectHeaderFace({ header }: { header: Header }): React.JSX.Element {
  const repos = useAppStoreKey('repos')
  const index = faceIndexes('project', projectFaceEntries(repos)).get(header.repo.id)
  const live = useProjectLive(header)
  return (
    <SidebarFace
      kind="project"
      index={index ?? faceIndex('project', header.repo.id)}
      size={18}
      shape="squircle"
      live={live}
    />
  )
}
