import type { Worktree } from '../../../../../../shared/worktree/types'
import { getReadonlyWorkspaceAttachments } from '../../../../../../shared/workspace-attachments/workspace-attachments'
import type { WorktreeCardLinearIssueDisplay } from '../metadata/worktree-card-meta-types'

/** Links saved by earlier versions stay readable; nothing here contacts Linear. */
export function getWorktreeCardLinearIssueDisplay(
  worktree: Worktree
): (WorktreeCardLinearIssueDisplay & { savedTitle?: string }) | null {
  const identifier = worktree.linkedLinearIssue
  if (!identifier) {
    return null
  }
  const matches = getReadonlyWorkspaceAttachments(worktree).filter(
    (item) =>
      item.provider === 'linear' && (item.identifier ?? item.linearIdentifier) === identifier
  )
  // Why: two workspaces can share an identifier, so an ambiguous match shows only the identifier.
  const saved = matches.length === 1 ? matches[0] : undefined
  return {
    identifier,
    title: saved?.title ?? identifier,
    savedTitle: saved?.title,
    url: saved?.url
  }
}
