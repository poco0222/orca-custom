import type { TaskPageComposerActionsModel } from '../../use-task-page-composer-actions'
import { RailPageViews } from '@/components/rail-page/RailPageToolbar'
import type { GitHubTaskKind } from '@/components/task-page/task-page-localized-options'
import { useTranslate } from '@/i18n/use-translate'

type Props = { model: TaskPageComposerActionsModel }

export function TaskPageGitHubViews({ model }: Props): React.JSX.Element | null {
  const t = useTranslate()
  const {
    githubMode,
    activeGithubTaskKind,
    setGithubMode,
    setTaskResumeState,
    handleSelectGithubTaskKind
  } = model
  const selectMode = (mode: GitHubTaskKind | 'project'): void => {
    if (mode === 'project') {
      setGithubMode('project')
      setTaskResumeState({ githubMode: 'project' })
      return
    }
    setGithubMode('items')
    setTaskResumeState({ githubMode: 'items' })
    handleSelectGithubTaskKind(mode)
  }
  return (
    <RailPageViews
      label={t('auto.components.TaskPage.acef77f7ca', 'GitHub')}
      value={githubMode === 'project' ? 'project' : activeGithubTaskKind}
      onValueChange={selectMode}
      onReselect={selectMode}
      items={[
        { value: 'prs', label: t('auto.components.TaskPage.137e2a8a01', 'PRs') },
        { value: 'issues', label: t('auto.components.TaskPage.dfc0c79bd8', 'Issues') },
        { value: 'project', label: t('auto.components.TaskPage.727069bee5', 'Projects') }
      ]}
    />
  )
}
