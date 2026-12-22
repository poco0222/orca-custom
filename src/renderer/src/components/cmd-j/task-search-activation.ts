import { isWorktreeRetiredByRemoval } from '../../../../shared/worktree/removal/removal-visibility'
import { useAppStore } from '@/store'
import { getPaletteWorktreeExecutionHostId } from '@/lib/workspace/search/palette-repo-resolution'
import { getWorkspaceAttachments } from '../../../../shared/workspace-attachments/workspace-attachments'
import {
  getProvenWorkspaceReferenceIdentity,
  parseWorkspaceReferenceUrl
} from '../../../../shared/workspace-attachments/workspace-reference-identity'
import { getLinkedWorkItemWorkspaceName } from '../../../../shared/workspace/naming/workspace-name'
import type { LinkedWorkItemSummary } from '@/lib/workspace/creation/new-workspace'
import type { Worktree } from '../../../../shared/worktree/types'
import {
  haveConflictingTaskSourceAccounts,
  type TaskSourceContext
} from '../../../../shared/work-items/task-source-context'
import type { CmdJTaskSearchResult } from './task-search-results'

function sourceMatches(source: TaskSourceContext, target: TaskSourceContext): boolean {
  return (
    source.provider === target.provider &&
    source.hostId === target.hostId &&
    !haveConflictingTaskSourceAccounts(source, target)
  )
}

export function findCmdJTaskWorkspace(
  result: CmdJTaskSearchResult,
  workspaces: readonly Worktree[]
): Worktree | undefined {
  let identity: string | undefined
  try {
    identity = getProvenWorkspaceReferenceIdentity(
      parseWorkspaceReferenceUrl(result.issue.url, 'github')
    )
  } catch {
    return undefined
  }
  if (!identity) {
    return undefined
  }
  return workspaces
    .filter((workspace) => !workspace.isArchived && !isWorktreeRetiredByRemoval(workspace))
    .find((workspace) =>
      getWorkspaceAttachments(workspace).some((item) => {
        if (item.provider !== 'github' || getProvenWorkspaceReferenceIdentity(item) !== identity) {
          return false
        }
        // Legacy links have no source owner, so only their own execution host is safe.
        return item.taskSourceContext
          ? sourceMatches(item.taskSourceContext, result.sourceContext)
          : (getPaletteWorktreeExecutionHostId(workspace) ?? 'local') ===
              result.sourceContext.hostId
      })
    )
}

export function openCmdJTask(result: CmdJTaskSearchResult, createWorkspace = false): void {
  const state = useAppStore.getState()
  state.closeModal()
  const { issue, initialRepoId, sourceContext } = result
  if (createWorkspace) {
    const linkedWorkItem: LinkedWorkItemSummary = {
      provider: 'github',
      type: 'issue',
      number: issue.number,
      title: issue.title,
      url: issue.url
    }
    queueMicrotask(() =>
      useAppStore.getState().openModal('new-workspace-composer', {
        linkedWorkItem,
        prefilledName: getLinkedWorkItemWorkspaceName(linkedWorkItem).seedName,
        initialRepoId,
        taskSourceContext: sourceContext,
        telemetrySource: 'command_palette'
      })
    )
    return
  }
  state.openTaskPage(
    {
      taskSource: 'github',
      ...(initialRepoId ? { preselectedRepoId: initialRepoId } : {}),
      openGitHubWorkItem: issue,
      openGitHubSourceContext: sourceContext
    },
    { recordTasksInteraction: false }
  )
}
