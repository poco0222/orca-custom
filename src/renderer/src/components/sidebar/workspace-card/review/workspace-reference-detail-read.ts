import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { PrioritySemaphore } from '../../../../../../shared/concurrency/priority-semaphore'
import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { getTaskSourceCacheScope } from '../../../../../../shared/work-items/task-source-context'
import { getGitHubIssueUrlRepository } from '../../../../../../shared/worktree/github-issue-repository'
import { issueCacheSuffix } from '@/store/github/cache/cache-identity'
import { canReadWorkspaceReferenceReview } from './workspace-reference-review-source'
import { isWorkspaceRepositoryAttachment } from '../metadata/worktree-attachment-editing'
import {
  matchesWorkspaceReferenceUrl,
  matchWorkspaceReferenceReview,
  type WorkspaceReferenceDetails,
  type WorkspaceReferenceRequest
} from './workspace-reference-details'

type Entry<T> = { data: T | null; fetchedAt: number; stale?: boolean }
const reads = new PrioritySemaphore(3)

export const WORKSPACE_REFERENCE_CACHES = ['hostedReviewCache', 'issueCache'] as const
type ReferenceCache = (typeof WORKSPACE_REFERENCE_CACHES)[number]
type ReferenceCacheState = Pick<AppState, ReferenceCache>

// Keep long-lived readers out of the read closures' store-snapshot scope.
function cacheEntryReader<K extends ReferenceCache>(cache: K, key: string) {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: both sides index the same cache K; TypeScript loses that correlation at the second index.
  return (state: ReferenceCacheState) => state[cache]?.[key] as AppState[K][string] | undefined
}

function lookup<T>(
  state: AppState,
  getRawEntry: (state: ReferenceCacheState) => Entry<T> | undefined,
  read: (signal?: AbortSignal) => Promise<T | null>,
  project: (value: T) => WorkspaceReferenceDetails | null
) {
  const entry = getRawEntry(state)
  return {
    getRawEntry,
    getEntry: () => entry && { ...entry, data: entry.data && project(entry.data) },
    read: async (signal?: AbortSignal) => {
      const value = await read(signal)
      return value && project(value)
    }
  }
}

export function getWorkspaceReferenceLookup(request: WorkspaceReferenceRequest, state: AppState) {
  const { item, workspace, repo, sourceContext } = request
  if (item.type !== 'issue') {
    if (!repo || !canReadWorkspaceReferenceReview(request, request.knownProvider)) {
      return null
    }
    return lookup(
      state,
      cacheEntryReader('hostedReviewCache', request.key),
      () =>
        state.fetchHostedReviewForBranch(repo.path, workspace.branch ?? '', {
          exactReviewKey: request.key,
          repoId: repo.id,
          repoOwnerExecutionHostId: getRepoExecutionHostId(repo),
          admissionTier: request.admissionTier ?? 'interactive',
          background: request.background,
          linkedGitHubPR: item.provider === 'github' ? item.number : null,
          linkedGitLabMR: item.provider === 'gitlab' ? item.number : null,
          linkedBitbucketPR: item.provider === 'bitbucket' ? item.number : null,
          linkedAzureDevOpsPR: item.provider === 'azure-devops' ? item.number : null,
          linkedGiteaPR: item.provider === 'gitea' ? item.number : null
        }),
      (review) =>
        matchWorkspaceReferenceReview(item, review)
          ? { title: review.title, url: review.url, review }
          : null
    )
  }
  if (!sourceContext) {
    return null
  }
  if (
    item.provider === 'github' &&
    repo &&
    sourceContext.provider === 'github' &&
    isWorkspaceRepositoryAttachment(item, repo)
  ) {
    const scope = getTaskSourceCacheScope(sourceContext)
    const ownerRepo = getGitHubIssueUrlRepository(item.url, item.number)
    const cacheKey = `${scope}::${repo.id}::${issueCacheSuffix(item.number, ownerRepo)}`
    return lookup(
      state,
      cacheEntryReader('issueCache', cacheKey),
      () => state.fetchIssue(repo.path, item.number, { repoId: repo.id, sourceContext, ownerRepo }),
      (issue) =>
        issue.number === item.number && matchesWorkspaceReferenceUrl(item, issue.url)
          ? { title: issue.title, url: issue.url, issueState: issue.state }
          : null
    )
  }
  return null
}

export async function readWorkspaceReferenceDetails(
  request: WorkspaceReferenceRequest,
  signal?: AbortSignal
): Promise<WorkspaceReferenceDetails | null> {
  const release = await reads.acquire(request.admissionTier === 'background' ? 1 : 0, signal)
  try {
    if (signal?.aborted) {
      return null
    }
    return (
      (await getWorkspaceReferenceLookup(request, useAppStore.getState())?.read(signal)) ?? null
    )
  } finally {
    // Native reads retain admission until settlement, even after demand disappears.
    release()
  }
}
