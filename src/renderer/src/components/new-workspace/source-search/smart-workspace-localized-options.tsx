import type React from 'react'
import { CaseSensitive, GitBranch, Github, Sparkles } from 'lucide-react'

import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { WorkItemSourceMode } from '../name-field/smart-workspace-name-field-model'

export type SmartWorkspaceNameModeOption = {
  id: WorkItemSourceMode
  label: string
  Icon: React.ComponentType<{ className?: string }>
}

export function getSmartWorkspaceNameModes(
  t: Translate = translate
): SmartWorkspaceNameModeOption[] {
  return [
    {
      id: 'smart',
      label: t('auto.components.new.workspace.SmartWorkspaceNameField.b3c60c2b7c', 'Smart'),
      Icon: Sparkles
    },
    {
      id: 'github',
      label: t('auto.components.new.workspace.SmartWorkspaceNameField.0a180280bd', 'GitHub'),
      Icon: Github
    },
    {
      id: 'branches',
      label: t('auto.components.new.workspace.SmartWorkspaceNameField.2e4c7c95fe', 'Branch'),
      Icon: GitBranch
    },
    {
      id: 'text',
      label: t('auto.components.new.workspace.SmartWorkspaceNameField.6f07a18604', 'Name'),
      Icon: CaseSensitive
    }
  ]
}
