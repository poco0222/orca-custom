import { repoOwnsWorktreeHost } from '@/store/repos/repo-host-identity'
import {
  getRepoExecutionHostId,
  toRuntimeExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { isFolderRepo } from '../../../../../../shared/repository/repo-kind'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'

export type DeleteTargetRepoRef = Pick<
  Worktree,
  'repoId' | 'hostId' | 'runtimeOwnerEnvironmentId' | 'taskFolderRoot'
>

/** The project rows a delete target may belong to. Repo ids repeat across hosts, so never by id alone. */
export function findDeleteTargetRepos(
  repos: readonly Repo[],
  worktree: DeleteTargetRepoRef
): Repo[] {
  const sameId = repos.filter((repo) => repo.id === worktree.repoId)
  const owners = sameId.filter((repo) => repoOwnsWorktreeHost(repo, worktree))
  if (owners.length > 0) {
    return owners
  }
  const environmentId = worktree.runtimeOwnerEnvironmentId?.trim()
  const hostId = environmentId ? toRuntimeExecutionHostId(environmentId) : worktree.hostId
  if (hostId) {
    // A paired server's rows can lack the nested SSH target that tells them apart.
    return hostId.startsWith('runtime:')
      ? sameId.filter((repo) => getRepoExecutionHostId(repo) === hostId)
      : []
  }
  // A legacy unstamped row belongs to a remote project only when no other host has that id.
  return new Set(sameId.map(getRepoExecutionHostId)).size === 1 ? sameId : []
}

/** Unknown or mixed owners read as Git: promising the folder stays would skip the loss checks. */
export function isFolderWorkspaceDelete(
  repos: readonly Repo[],
  worktree: DeleteTargetRepoRef | null | undefined
): boolean {
  if (!worktree || worktree.taskFolderRoot) {
    return false
  }
  const owners = findDeleteTargetRepos(repos, worktree)
  return owners.length > 0 && owners.every(isFolderRepo)
}
