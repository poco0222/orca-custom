import type { TaskSourceContext } from '../../../../../shared/work-items/task-source-context'
import {
  buildGitHubWorkspaceSource,
  type WorkspaceSourceLinkedItem
} from '../../../../../shared/new-workspace/workspace-source'
import { parseGitHubIssueOrPRLink } from '../../../../../shared/github/repositories/links'
import type { RowEntry } from '../name-field/smart-workspace-name-field-model'

export function resolveWorkItemSourceRow(
  row: RowEntry,
  context: TaskSourceContext | null
): (WorkspaceSourceLinkedItem & { taskSourceContext?: TaskSourceContext }) | null {
  if (row.kind !== 'github') {
    return null
  }
  const { type, number, title, url, repoId } = row.item
  const link = parseGitHubIssueOrPRLink(url)
  return {
    provider: buildGitHubWorkspaceSource({ ...row.item, type }).provider,
    type,
    number,
    title,
    url,
    repoId,
    taskSourceContext: context
      ? {
          ...context,
          providerIdentity: link
            ? { provider: 'github' as const, ...link.slug }
            : context.providerIdentity
        }
      : undefined
  }
}
