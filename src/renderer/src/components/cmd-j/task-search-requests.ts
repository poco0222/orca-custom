import { useAppStore } from '@/store'
import {
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { PaletteFilterState } from './palette-filter'
import { getTaskEligibleRepos } from '../../../../shared/work-items/task-repo-selection'
import { getGitHubSourceAvailability } from '../task-page/source-selection/task-source-provider-availability'
import { getTaskPageRepoSourceContext } from '../../lib/work-items/task-repo-source-context'
import { makeCmdJTaskSearchResult, type CmdJTaskSearchResult } from './task-search-results'

const RESULT_LIMIT = 12
export type CmdJTaskSearchRequest = {
  id: string
  provider: 'github'
  hostId: ExecutionHostId
  hostLabel: string
  run: () => Promise<CmdJTaskSearchResult[]>
}

export function createCmdJTaskSearchRequests(args: {
  query: string
  repos: readonly Repo[]
  filter: PaletteFilterState
  hostLabels: ReadonlyMap<string, string>
  signal: AbortSignal
}): CmdJTaskSearchRequest[] {
  const { query, filter, signal, hostLabels } = args
  const state = useAppStore.getState()
  const requests: CmdJTaskSearchRequest[] = []
  const eligibleRepos = args.repos.filter(
    (repo) =>
      (!filter.repoIds.length || filter.repoIds.includes(repo.id)) &&
      (!filter.hostIds.length || filter.hostIds.includes(getRepoExecutionHostId(repo)))
  )
  for (const repo of getTaskEligibleRepos(eligibleRepos)) {
    const source = getTaskPageRepoSourceContext(repo, 'github')
    if (!source) {
      continue
    }
    if (
      getGitHubSourceAvailability({
        contexts: [source],
        preflightStatus: state.preflightStatus,
        preflightReady: source.hostId === 'local' && state.preflightStatusChecked
      }).length
    ) {
      continue
    }
    const hostLabel = hostLabels.get(source.hostId) ?? source.hostId
    requests.push({
      id: `github:${source.hostId}:${repo.id}`,
      provider: 'github',
      hostId: source.hostId,
      hostLabel,
      run: async () => {
        if (signal.aborted) {
          return []
        }
        // Why: a search held by a pending source save is obsolete, not empty; re-read once it settles.
        const items = await state.githubSourceCollections.readCurrent(
          [repo],
          () =>
            state.fetchWorkItems(repo.id, repo.path, RESULT_LIMIT, `is:issue is:open ${query}`, {
              sourceContext: source,
              requireComplete: true
            }),
          signal
        )
        if (!items) {
          throw new Error('GitHub search did not settle.')
        }
        // Open-only is applied to what Cmd-J shows, after pending edits (a reopen) are added.
        return items
          .filter((issue) => issue.type === 'issue')
          .map((issue) => makeCmdJTaskSearchResult(issue, source, repo.id, hostLabel))
      }
    })
  }
  return requests
}
