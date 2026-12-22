import { useMemo } from 'react'
import { appStoreActions } from '@/store/actions'
import { buildTaskSourceContextFromRepo } from '../../../../../shared/work-items/task-source-context'
import { useSmartWorkspaceFieldAvailability } from './use-smart-workspace-field-availability'
import { useWorkItemSourceState } from './use-work-item-source-state'
import type {
  NormalizedWorkItemSourceSearchProps,
  RepoBackedSearchTarget
} from '../name-field/smart-workspace-name-field-model'

export function useWorkItemSourceFoundation(props: NormalizedWorkItemSourceSearchProps) {
  const {
    repos,
    repoId,
    githubSourceContext: githubSourceContextOverride,
    repoBackedSearchRepos,
    textOnly,
    value
  } = props
  const { fetchWorkItems, fetchWorkItemsAcrossRepos, getCachedWorkItems } = appStoreActions
  const selectedRepo = useMemo(
    () =>
      props.selectedRepo !== undefined
        ? props.selectedRepo
        : (repos.find((repo) => repo.id === repoId) ?? null),
    [props.selectedRepo, repoId, repos]
  )
  const githubSourceContext = useMemo(() => {
    if (githubSourceContextOverride?.provider === 'github') {
      return githubSourceContextOverride
    }
    return selectedRepo
      ? buildTaskSourceContextFromRepo({
          provider: 'github',
          projectId: selectedRepo.id,
          repo: selectedRepo
        })
      : null
  }, [githubSourceContextOverride, selectedRepo])
  const repoBackedSearchTargets = useMemo<RepoBackedSearchTarget[]>(
    () =>
      (repoBackedSearchRepos.length > 0
        ? repoBackedSearchRepos
        : selectedRepo
          ? [selectedRepo]
          : []
      ).map((repo) => ({
        repo,
        githubSourceContext:
          repo.id === selectedRepo?.id && githubSourceContext?.provider === 'github'
            ? githubSourceContext
            : buildTaskSourceContextFromRepo({
                provider: 'github',
                projectId: repo.id,
                repo
              })
      })),
    [githubSourceContext, repoBackedSearchRepos, selectedRepo]
  )
  const state = useWorkItemSourceState(textOnly, value)
  const availability = useSmartWorkspaceFieldAvailability(props, state)

  return {
    ...props,
    ...state,
    ...availability,
    fetchWorkItems,
    fetchWorkItemsAcrossRepos,
    getCachedWorkItems,
    selectedRepo,
    githubSourceContext,
    repoBackedSearchTargets
  }
}
