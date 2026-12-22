import type { TaskPageResumeRestorationModel } from './use-task-page-resume-restoration'
import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { GitHubTaskKind } from '../../../../shared/work-items/task-github-search'
import { buildGitHubRepoUrl } from '../../../../shared/github/repositories/links'
import { getTaskSourceContextSummary } from './source-selection/task-source-context-summary'
import { getGitHubProjectSourceSummary } from './task-page-source-context'

type TaskPageSourceDisplayInput = TaskPageResumeRestorationModel & {
  activeGithubTaskKind: GitHubTaskKind
}

/** The Tasks source claims (summary, repo link) come from the list's resolved sources once mode and kind are known. */
export function useTaskPageSourceDisplay<Model extends TaskPageSourceDisplayInput>(model: Model) {
  const {
    githubMode,
    githubSourceLabel,
    selectedRepos,
    perRepoSourceState,
    githubSourceDisplayState,
    taskSourceRepoContexts,
    taskSourceHostAvailability,
    accountBackedTaskSourceHostId,
    hostRegistryById,
    hostLabelById,
    activeGithubTaskKind
  } = model
  const t = useTranslate()
  // Why strict kind: Issues and PRs resolve independently; the other kind's repo is not this list's source.
  const githubActiveSources = useMemo(
    () =>
      githubSourceDisplayState.map(
        ({ sources }) => (activeGithubTaskKind === 'prs' ? sources?.prs : sources?.issues) ?? null
      ),
    [activeGithubTaskKind, githubSourceDisplayState]
  )
  const taskSourceContextSummary = useMemo(() => {
    if (githubMode === 'project') {
      return getGitHubProjectSourceSummary(
        {
          providerLabel: githubSourceLabel,
          hostId: accountBackedTaskSourceHostId,
          host: hostRegistryById.get(accountBackedTaskSourceHostId),
          hostLabelById
        },
        t
      )
    }
    return getTaskSourceContextSummary(
      {
        providerLabel: githubSourceLabel,
        repoContexts: taskSourceRepoContexts,
        repoIdentities: githubActiveSources.map((source) =>
          source ? { provider: 'github' as const, ...source } : null
        ),
        hostAvailability: taskSourceHostAvailability,
        hostLabelById,
        selectedRepoCount: selectedRepos.length
      },
      t
    )
  }, [
    accountBackedTaskSourceHostId,
    githubActiveSources,
    githubMode,
    githubSourceLabel,
    hostLabelById,
    hostRegistryById,
    selectedRepos.length,
    t,
    taskSourceHostAvailability,
    taskSourceRepoContexts
  ])
  const selectedGitHubRepoExternalLink = useMemo(() => {
    if (selectedRepos.length !== 1) {
      return null
    }
    const [repo] = selectedRepos
    // Why: Projects keeps its selected-repository shortcut; Issues/PRs open exactly the listed source.
    const projectSources =
      githubMode === 'project'
        ? perRepoSourceState.find((state) => state.repoId === repo.id)?.sources
        : null
    const slug =
      githubMode === 'project'
        ? activeGithubTaskKind === 'issues'
          ? (projectSources?.issues ?? projectSources?.prs)
          : (projectSources?.prs ?? projectSources?.issues)
        : githubActiveSources[0]
    const url = buildGitHubRepoUrl(slug)
    return url && slug ? { url, label: `${slug.owner}/${slug.repo}` } : null
  }, [activeGithubTaskKind, githubActiveSources, githubMode, perRepoSourceState, selectedRepos])
  return {
    ...model,
    taskSourceContextSummary,
    selectedGitHubRepoExternalLink
  }
}
