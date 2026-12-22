import type { TaskPageSourceAvailabilityPreludeModel } from './use-task-page-source-availability'
import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { getTaskSourceAvailabilityNotice } from './source-selection/task-source-context-summary'
import { getGitHubTaskEmptyState } from './task-page-empty-state'
export function useTaskPageSourceSummary<Model extends TaskPageSourceAvailabilityPreludeModel>(
  model: Model
) {
  const { selectedRepos, taskSourceRepoContexts, hostLabelById, taskSourceHostAvailability } = model
  const t = useTranslate()
  const githubSourceLabel = t('auto.components.TaskPage.acef77f7ca', 'GitHub')
  const taskSourceAvailabilityNotice = useMemo(
    () =>
      getTaskSourceAvailabilityNotice(
        {
          providerLabel: githubSourceLabel,
          sourceCount: Math.max(1, taskSourceRepoContexts.length),
          hostAvailability: taskSourceHostAvailability,
          hostLabelById
        },
        t
      ),
    [t, githubSourceLabel, hostLabelById, taskSourceHostAvailability, taskSourceRepoContexts.length]
  )
  const githubEmptyState = useMemo(
    () => getGitHubTaskEmptyState(selectedRepos.length, t),
    [selectedRepos.length, t]
  )
  return {
    ...model,
    githubSourceLabel,
    taskSourceAvailabilityNotice,
    githubEmptyState
  }
}
export type TaskPageSourceSummaryModel = ReturnType<typeof useTaskPageSourceSummary>
