import {
  getRepoExecutionHostIdOrDefault,
  getWorktreeExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { GroupHeaderRow } from '../../../../../shared/sidebar-list/row-types'

type HeaderHosts = Pick<GroupHeaderRow, 'hostId' | 'hostRepos'>

/** The hosts a header still shows: its own, else those it spans (a popped-out host leaves this list); null for any. */
export function shownHosts(row: HeaderHosts): ExecutionHostId[] | null {
  return row.hostId ? [row.hostId] : row.hostRepos ? [...row.hostRepos.keys()] : null
}

/** A repo header's identity for the glass tree (its own registration, a repeated host copy included) and the
 *  registrations and hosts it stands for; independent of the drag identity, which repeated copies do not carry. */
export function glassHeaderData(
  projectId: string | undefined,
  row: HeaderHosts & Pick<GroupHeaderRow, 'repoIds'>
): Record<string, string | undefined> {
  return projectId
    ? {
        'data-glass-project': projectId,
        'data-repo-header-host': row.hostId ?? '',
        'data-repo-header-hosts': row.hostId ? undefined : shownHosts(row)?.join('\n'),
        'data-repo-header-members': row.repoIds?.join('\n')
      }
    : {}
}

/** A header's live workspaces with the host each really runs on: the registration on its own host first (one repo
 *  id may be registered on several hosts; an unstamped workspace is local), else the one the map kept, as the
 *  sidebar feed resolves it. Only hosts the header still shows count. */
export function headerWorktrees(
  repoIds: readonly string[],
  hosts: readonly string[] | null,
  worktreesByRepo: Readonly<Record<string, readonly Worktree[] | undefined>>,
  repos: readonly Repo[],
  repoMap: ReadonlyMap<string, Repo>
): { id: string; host: ExecutionHostId }[] {
  const repoOf = (w: Worktree): Repo | undefined =>
    repos.find(
      (r) =>
        r.id === w.repoId &&
        getRepoExecutionHostIdOrDefault(r, LOCAL_EXECUTION_HOST_ID) ===
          (w.hostId ?? LOCAL_EXECUTION_HOST_ID)
    ) ?? repoMap.get(w.repoId)
  return repoIds.flatMap((id) =>
    (worktreesByRepo[id] ?? [])
      .map((w) => ({ w, host: getWorktreeExecutionHostId(w, repoOf(w)) }))
      .filter(({ w, host }) => !w.isArchived && (!hosts || hosts.includes(host)))
      .map(({ w, host }) => ({ id: w.id, host }))
  )
}
