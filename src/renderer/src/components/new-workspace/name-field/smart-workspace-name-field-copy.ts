import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { WorkItemSourceMode } from './smart-workspace-name-field-model'

export function getSmartWorkspaceNameFieldCopy(
  {
    crossRepoSwitchTarget,
    disabled,
    disabledPlaceholder,
    mode
  }: {
    crossRepoSwitchTarget: 'project' | 'task-source'
    disabled: boolean
    disabledPlaceholder?: string
    mode: WorkItemSourceMode
  },
  t: Translate = translate
) {
  const crossRepoSwitchIsTaskSource = crossRepoSwitchTarget === 'task-source'
  const crossRepoSwitchTitle = crossRepoSwitchIsTaskSource
    ? t(
        'auto.components.new.workspace.SmartWorkspaceNameField.switchTaskSourceTitle',
        'Switch task source?'
      )
    : t('auto.components.new.workspace.SmartWorkspaceNameField.4bd98f1091', 'Switch project?')
  const formatCrossRepoSwitchDescription = (repoSlug: string): string =>
    crossRepoSwitchIsTaskSource
      ? t(
          'auto.components.new.workspace.SmartWorkspaceNameField.crossRepoDifferentTaskSource',
          'The GitHub URL points to {{repo}}, which is different from the selected task source.',
          { repo: repoSlug }
        )
      : t(
          'auto.components.new.workspace.SmartWorkspaceNameField.crossRepoDifferentProject',
          'The GitHub URL points to {{repo}}, which is different from the selected project.',
          { repo: repoSlug }
        )
  const crossRepoSwitchFallbackLabel = crossRepoSwitchIsTaskSource
    ? t(
        'auto.components.new.workspace.SmartWorkspaceNameField.currentTaskSource',
        'current task source'
      )
    : t('auto.components.new.workspace.SmartWorkspaceNameField.fda67f0b61', 'current project')
  const placeholder = disabled
    ? (disabledPlaceholder ??
      t('auto.components.new.workspace.SmartWorkspaceNameField.unavailable', 'Unavailable'))
    : mode === 'smart'
      ? t(
          'auto.components.new.workspace.SmartWorkspaceNameField.placeholderWorkspaceName',
          'Type a workspace name'
        )
      : mode === 'github'
        ? t(
            'auto.components.new.workspace.SmartWorkspaceNameField.searchGitHub',
            'Search GitHub PRs and issues'
          )
        : mode === 'branches'
          ? t(
              'auto.components.new.workspace.SmartWorkspaceNameField.searchBranches',
              'Search branches'
            )
          : t(
              'auto.components.new.workspace.SmartWorkspaceNameField.workspaceName',
              'Workspace name'
            )

  return {
    crossRepoSwitchTitle,
    formatCrossRepoSwitchDescription,
    crossRepoSwitchFallbackLabel,
    placeholder
  }
}
