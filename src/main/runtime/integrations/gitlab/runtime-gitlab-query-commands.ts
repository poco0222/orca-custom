import type {
  GitLabMRInvolvement,
  GitLabProjectRef,
  GitLabWorkItem,
  MRListState
} from '../../../../shared/gitlab/gitlab-types'
import type {
  diagnoseAuth,
  getRateLimit
} from '../../../gitlab/requests/gitlab-auth-and-rate-limit'
import type {
  getWorkItemByProjectRef,
  listTodos,
  listWorkItems
} from '../../../gitlab/work-items/work-item-queries'
import type {
  listAssignableUsers,
  listLabels
} from '../../../gitlab/projects/project-label-and-member-lookup'
import type { listIssues } from '../../../gitlab/issues/gitlab-issue-queries'
import type { listMergeRequests } from '../../../gitlab/merge-requests/merge-request-list'
import type { GitLabIssueListState } from '../../../gitlab/requests/gitlab-preload-args'
import type { getWorkItemDetails } from '../../../gitlab/work-items/work-item-details'

export type RuntimeGitLabQueryCommands = {
  listGitLabRepoWorkItems(
    repoSelector: string,
    state?: MRListState,
    page?: number,
    perPage?: number,
    query?: string
  ): Promise<Awaited<ReturnType<typeof listWorkItems>>>
  listGitLabRepoMRs(
    repoSelector: string,
    state?: MRListState,
    page?: number,
    perPage?: number,
    query?: string,
    involvement?: GitLabMRInvolvement
  ): Promise<Awaited<ReturnType<typeof listMergeRequests>>>
  listGitLabRepoIssues(
    repoSelector: string,
    state?: GitLabIssueListState,
    assignee?: string,
    limit?: number,
    page?: number,
    query?: string
  ): Promise<{
    items: GitLabWorkItem[]
    totalPages: number
    error?: Awaited<ReturnType<typeof listIssues>>['error']
  }>
  listGitLabRepoTodos(repoSelector: string): Promise<Awaited<ReturnType<typeof listTodos>>>
  diagnoseGitLabAuth(): Promise<Awaited<ReturnType<typeof diagnoseAuth>>>
  getGitLabRateLimit(options?: {
    force?: boolean
    host?: string | null
  }): Promise<Awaited<ReturnType<typeof getRateLimit>>>
  listGitLabRepoLabels(repoSelector: string): Promise<Awaited<ReturnType<typeof listLabels>>>
  listGitLabRepoAssignableUsers(
    repoSelector: string
  ): Promise<Awaited<ReturnType<typeof listAssignableUsers>>>
  getGitLabRepoWorkItemDetails(
    repoSelector: string,
    iid: number,
    type: 'issue' | 'mr',
    projectRef?: GitLabProjectRef | null,
    includeReviewDetails?: boolean,
    markViewerComments?: boolean
  ): Promise<Awaited<ReturnType<typeof getWorkItemDetails>>>
  getGitLabRepoWorkItemByPath(
    repoSelector: string,
    projectRef: GitLabProjectRef,
    iid: number,
    type: 'issue' | 'mr'
  ): Promise<Awaited<ReturnType<typeof getWorkItemByProjectRef>>>
}
