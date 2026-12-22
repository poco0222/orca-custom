import type {
  GitLabIssueUpdate,
  GitLabMRInlineCommentInput,
  GitLabMRUpdate,
  GitLabProjectRef
} from '../../../../shared/gitlab/gitlab-types'
import type { addIssueComment, createIssue } from '../../../gitlab/issues/gitlab-issue-queries'
import type {
  addMRComment,
  addMRInlineComment,
  resolveMRDiscussion,
  updateMRReviewers
} from '../../../gitlab/merge-requests/merge-request-review-mutations'
import type { closeMR, mergeMR } from '../../../gitlab/merge-requests/merge-request-state-mutations'
import type { getJobTrace, retryJob } from '../../../gitlab/pipelines/pipeline-job-mutations'
import type { updateIssue } from '../../../gitlab/issues/issue-update'
import type { updateMR } from '../../../gitlab/merge-requests/merge-request-update'

export type RuntimeGitLabMutationCommands = {
  createGitLabRepoIssue(
    repoSelector: string,
    title: string,
    body: string
  ): ReturnType<typeof createIssue>
  updateGitLabRepoIssue(
    repoSelector: string,
    number: number,
    updates: GitLabIssueUpdate,
    projectRef?: GitLabProjectRef | null
  ): ReturnType<typeof updateIssue>
  addGitLabRepoIssueComment(
    repoSelector: string,
    number: number,
    body: string,
    projectRef?: GitLabProjectRef | null
  ): ReturnType<typeof addIssueComment>
  addGitLabRepoMRComment(
    repoSelector: string,
    iid: number,
    body: string,
    projectRef?: GitLabProjectRef | null
  ): ReturnType<typeof addMRComment>
  addGitLabRepoMRInlineComment(
    repoSelector: string,
    iid: number,
    input: GitLabMRInlineCommentInput,
    projectRef?: GitLabProjectRef | null
  ): ReturnType<typeof addMRInlineComment>
  resolveGitLabRepoMRDiscussion(
    repoSelector: string,
    iid: number,
    discussionId: string,
    resolved: boolean,
    projectRef?: GitLabProjectRef | null
  ): ReturnType<typeof resolveMRDiscussion>
  getGitLabRepoJobTrace(
    repoSelector: string,
    jobId: number,
    projectRef?: GitLabProjectRef | null
  ): ReturnType<typeof getJobTrace>
  retryGitLabRepoJob(
    repoSelector: string,
    jobId: number,
    projectRef?: GitLabProjectRef | null
  ): ReturnType<typeof retryJob>
  mergeGitLabRepoMR(
    repoSelector: string,
    iid: number,
    method?: 'merge' | 'squash' | 'rebase',
    projectRef?: GitLabProjectRef | null
  ): ReturnType<typeof mergeMR>
  updateGitLabRepoMRState(
    repoSelector: string,
    iid: number,
    state: 'opened' | 'closed',
    projectRef?: GitLabProjectRef | null
  ): ReturnType<typeof closeMR>
  updateGitLabRepoMR(
    repoSelector: string,
    iid: number,
    updates: GitLabMRUpdate,
    projectRef?: GitLabProjectRef | null
  ): ReturnType<typeof updateMR>
  updateGitLabRepoMRReviewers(
    repoSelector: string,
    iid: number,
    reviewerIds: number[],
    projectRef?: GitLabProjectRef | null
  ): ReturnType<typeof updateMRReviewers>
}
