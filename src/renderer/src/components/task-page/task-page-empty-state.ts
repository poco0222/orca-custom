import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export type GitHubTaskEmptyState = {
  title: string
  description: string
}

export function getGitHubTaskEmptyState(
  selectedRepoCount: number,
  t: Translate = translate
): GitHubTaskEmptyState {
  if (selectedRepoCount === 0) {
    return {
      title: t(
        'auto.components.taskPageEmptyState.noProjectSourcesTitle',
        'No project sources selected'
      ),
      description: t(
        'auto.components.taskPageEmptyState.noProjectSourcesDescription',
        'Select at least one project source so Orca knows which host/account to fetch tasks from.'
      )
    }
  }
  return {
    title: t(
      'auto.components.taskPageEmptyState.noMatchingGitHubWorkTitle',
      'No matching GitHub work'
    ),
    description: t(
      'auto.components.taskPageEmptyState.changeQueryDescription',
      'Change the query or clear it.'
    )
  }
}
