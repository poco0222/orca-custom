import { getWorktreeGitIdentityDisplay } from '../../../../../../shared/worktree/row-display/git-identity-display'
import { useAppStoreKeyWhen } from '@/store/use-app-store-keys'
import { issueCacheKey as getIssueCacheKey } from '@/store/github/cache/cache-identity'
import { isFolderRepo } from '../../../../../../shared/repository/repo-kind'
import { parseWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'
import { getWorktreeGitHubIssueRepository } from '../../../../../../shared/worktree/github-issue-repository'
import {
  getWorktreeCardReviewCacheKeys,
  resolveWorktreeCardReview
} from '../review/worktree-card-review-resolution'
import type { WorktreeCardProps } from '../controller/worktree-card-model'
import type { useWorktreeCardFoundation } from '../controller/use-worktree-card-foundation'
import { useTranslate } from '@/i18n/use-translate'

type Foundation = ReturnType<typeof useWorktreeCardFoundation>

export function useWorktreeCardReviewDetails({
  worktree,
  repo,
  settings,
  hasProjectGroups,
  cardProps,
  newCardStyle
}: Pick<WorktreeCardProps, 'worktree' | 'repo'> &
  Pick<Foundation, 'settings' | 'hasProjectGroups' | 'cardProps' | 'newCardStyle'>) {
  const t = useTranslate()
  const gitIdentityDisplay = getWorktreeGitIdentityDisplay(worktree)
  const detachedHeadDisplay = gitIdentityDisplay?.kind === 'detached' ? gitIdentityDisplay : null
  const branch = gitIdentityDisplay?.kind === 'branch' ? gitIdentityDisplay.branchName : ''
  const folderWorkspaceId = worktree.id.startsWith('folder:')
    ? parseWorkspaceKey(worktree.id)?.type === 'folder'
      ? worktree.id.slice('folder:'.length)
      : null
    : null
  const isFolder = repo ? isFolderRepo(repo) : folderWorkspaceId !== null
  const hasPathIdentityEnabled = cardProps.includes('branch')
  const branchIdentityDisplay = !isFolder && branch.length > 0 ? branch : undefined
  // Why: without project groups a folder path is opt-in (Card display › Folder path), so hovers and
  // cards that never showed it keep hiding it until someone turns that row on.
  const folderPathIdentityDisplay =
    isFolder && (hasProjectGroups || hasPathIdentityEnabled) && worktree.path.trim().length > 0
      ? worktree.path
      : undefined
  const identityDisplay = branchIdentityDisplay ?? folderPathIdentityDisplay
  const showIdentityInNewCard = newCardStyle && hasPathIdentityEnabled && Boolean(identityDisplay)
  const folderMetaRowContent = newCardStyle
    ? hasPathIdentityEnabled && Boolean(folderPathIdentityDisplay)
    : isFolder
  const { hostedReviewCacheKey, prCacheKey } = getWorktreeCardReviewCacheKeys(
    worktree,
    repo,
    settings
  )
  const issueCacheKey =
    repo && worktree.linkedIssue
      ? getIssueCacheKey(
          repo.path,
          repo.id,
          worktree.linkedIssue,
          settings,
          repo.connectionId,
          repo.executionHostId,
          true,
          getWorktreeGitHubIssueRepository(worktree)
        )
      : ''

  // Subscribe to ONLY the specific cache key when linked, avoiding subscriptions on unlinked cards.
  const hostedReviewEntry = useAppStoreKeyWhen(
    Boolean(hostedReviewCacheKey),
    'hostedReviewCache',
    (cache) => cache[hostedReviewCacheKey],
    undefined
  )
  const prCacheEntry = useAppStoreKeyWhen(
    Boolean(prCacheKey),
    'prCache',
    (cache) => cache?.[prCacheKey],
    undefined
  )
  const issueEntry = useAppStoreKeyWhen(
    Boolean(issueCacheKey),
    'issueCache',
    (cache) => cache[issueCacheKey],
    undefined
  )

  const {
    linkedGitHubPR,
    linkedGitLabMR,
    linkedBitbucketPR,
    linkedAzureDevOpsPR,
    linkedGiteaPR,
    cachedBranchFallbackGitHubPRNumber,
    prDisplay
  } = resolveWorktreeCardReview(worktree, hostedReviewEntry, prCacheEntry, t)

  return {
    detachedHeadDisplay,
    branch,
    folderWorkspaceId,
    isFolder,
    branchIdentityDisplay,
    folderPathIdentityDisplay,
    identityDisplay,
    showIdentityInNewCard,
    folderMetaRowContent,
    hostedReviewCacheKey,
    issueCacheKey,
    issueEntry,
    linkedGitHubPR,
    linkedGitLabMR,
    linkedBitbucketPR,
    linkedAzureDevOpsPR,
    linkedGiteaPR,
    cachedBranchFallbackGitHubPRNumber,
    prDisplay
  }
}
