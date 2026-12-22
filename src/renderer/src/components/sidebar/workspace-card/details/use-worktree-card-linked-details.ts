import { useTranslate } from '@/i18n/use-translate'
import type { IssueInfo } from '../../../../../../shared/github/pull-requests/pull-request-types'
import { getWorktreeCardJiraIssueDisplay } from '../review/worktree-card-jira-issue-display'
import { getWorktreeCardLinearIssueDisplay } from '../review/worktree-card-linear-issue-display'
import type { WorktreeCardIssueDisplay } from '../metadata/worktree-card-meta-types'
import {
  coerceWorktreeCardVisibleTitle,
  getWorktreeCardTitleDisplay
} from '../identity/worktree-card-title-display'
import { useWorkspaceDeleteModifierPressed } from '../../workspace-actions/deletion/workspace-delete-quick-action'
import type { WorktreeCardProps } from '../controller/worktree-card-model'
import type { useWorktreeCardFoundation } from '../controller/use-worktree-card-foundation'
import type { useWorktreeCardReviewDetails } from './use-worktree-card-review-details'

type Foundation = ReturnType<typeof useWorktreeCardFoundation>
type ReviewDetails = ReturnType<typeof useWorktreeCardReviewDetails>

export function useWorktreeCardLinkedDetails({
  worktree,
  newCardStyle,
  deleteState,
  branch,
  issueEntry,
  prDisplay
}: Pick<WorktreeCardProps, 'worktree'> &
  Pick<Foundation, 'newCardStyle' | 'deleteState'> &
  Pick<ReviewDetails, 'branch' | 'issueEntry' | 'prDisplay'>) {
  const t = useTranslate()
  const issue: IssueInfo | null | undefined = worktree.linkedIssue
    ? issueEntry !== undefined
      ? issueEntry.data
      : undefined
    : null
  const issueDisplay: WorktreeCardIssueDisplay | null =
    issue ??
    (worktree.linkedIssue
      ? {
          number: worktree.linkedIssue,
          // Why: linked metadata persists immediately but GitHub details arrive async; show the link number so it doesn't look unlinked.
          title:
            issue === null
              ? t(
                  'auto.components.sidebar.useWorktreeCardLinkedDetails.issueUnavailable',
                  'Issue details unavailable'
                )
              : t(
                  'auto.components.sidebar.useWorktreeCardLinkedDetails.loadingIssue',
                  'Loading issue...'
                )
        }
      : null)
  const linearIssueDisplay = getWorktreeCardLinearIssueDisplay(worktree)
  const jiraIssueDisplay = getWorktreeCardJiraIssueDisplay(worktree)
  const visibleCardTitle = newCardStyle
    ? getWorktreeCardTitleDisplay({
        storedDisplayName: worktree.displayName,
        displayNameMode: worktree.displayNameMode,
        branchName: branch,
        // Fetched titles only: display fallbacks hold localized loading/unavailable placeholders.
        linearIssueTitle: linearIssueDisplay?.savedTitle,
        jiraIssueTitle: jiraIssueDisplay?.title,
        issueTitle: issue?.title,
        reviewTitle: prDisplay?.title
      })
    : coerceWorktreeCardVisibleTitle(worktree.displayName)
  const isDeleting = deleteState?.isDeleting ?? false
  const isQueuedForDeletion = deleteState?.phase === 'queued'
  const deleteLabel = isDeleting
    ? isQueuedForDeletion
      ? t('auto.components.sidebar.WorktreeCard.ef18787206', 'Queued for deletion')
      : t('auto.components.sidebar.WorktreeCard.691ccfd622', 'Deleting…')
    : ''
  const deleteModifierPressed = useWorkspaceDeleteModifierPressed()

  return {
    issueDisplay,
    linearIssueDisplay,
    jiraIssueDisplay,
    visibleCardTitle,
    isDeleting,
    isQueuedForDeletion,
    deleteLabel,
    deleteModifierPressed
  }
}
