import { resolveWorkItemSourceRow } from './work-item-source-selection'
import { useCallback, useMemo } from 'react'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { isSmartWorkspaceSourceQueryWithinLimit } from '../../../../../shared/new-workspace/smart-workspace-source-query'
import {
  EMPTY_REPO_SEARCH_REPOS,
  type NormalizedWorkItemSourceSearchProps,
  type WorkItemSourceSearchProps
} from '../name-field/smart-workspace-name-field-model'
import { useWorkItemSourceFoundation } from './use-work-item-source-foundation'
import { useSmartWorkspaceGithubSearch } from './use-smart-workspace-github-search'
import { useWorkItemSourcePresentation } from './use-work-item-source-presentation'
import { useSmartWorkspaceBranchSearch } from './use-smart-workspace-branch-search'

export function useWorkItemSourceSearch({
  disabled = false,
  textOnly = false,
  branchesEnabled = true,
  repoBackedSourcesDisabled = false,
  repoBackedSearchRepos = EMPTY_REPO_SEARCH_REPOS,
  crossRepoSwitchTarget = 'project',
  ...props
}: WorkItemSourceSearchProps) {
  // Why: translate()-based options must refresh on language changes without remounting.
  useUiLanguageRevision()
  const normalizedProps: NormalizedWorkItemSourceSearchProps = {
    ...props,
    disabled,
    textOnly,
    branchesEnabled,
    repoBackedSourcesDisabled,
    repoBackedSearchRepos,
    crossRepoSwitchTarget
  }
  const foundation = useWorkItemSourceFoundation(normalizedProps)
  const sourceQueryWithinLimit = useMemo(
    () => isSmartWorkspaceSourceQueryWithinLimit(foundation.debouncedQuery),
    [foundation.debouncedQuery]
  )
  const shouldQueryGithub =
    sourceQueryWithinLimit &&
    !repoBackedSourcesDisabled &&
    !textOnly &&
    foundation.repoBackedSearchTargets.length > 0 &&
    (foundation.mode === 'smart' || foundation.mode === 'github')

  useSmartWorkspaceGithubSearch({
    foundation,
    sourceQueryWithinLimit,
    shouldQueryGithub
  })
  useSmartWorkspaceBranchSearch(foundation)
  const presentation = useWorkItemSourcePresentation(foundation)
  const resolveRow = useCallback(
    (row: (typeof presentation.rows)[number]) =>
      resolveWorkItemSourceRow(row, foundation.githubSourceContext),
    [foundation.githubSourceContext]
  )
  return { ...foundation, ...presentation, resolveRow }
}

export type WorkItemSourceSearch = ReturnType<typeof useWorkItemSourceSearch>
