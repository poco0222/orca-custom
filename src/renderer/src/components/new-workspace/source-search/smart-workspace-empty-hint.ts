import { translate } from '@/i18n/i18n'
import type { WorkItemSourceMode } from '../name-field/smart-workspace-name-field-model'

export function translateSmartWorkspaceEmptyHint(mode: WorkItemSourceMode): string {
  switch (mode) {
    case 'smart':
      return translate(
        'auto.components.new.workspace.smart.workspace.empty.hint.42997fb707',
        'Start typing to create a name or find a source.'
      )
    case 'github':
      return translate(
        'auto.components.new.workspace.smart.workspace.empty.hint.b2bc38e7d7',
        'Start typing to search GitHub PRs and issues.'
      )
    case 'branches':
      return translate(
        'auto.components.new.workspace.smart.workspace.empty.hint.80e7791c93',
        'No matching branches.'
      )
    case 'text':
      return ''
  }
}
