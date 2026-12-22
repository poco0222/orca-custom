import type { RuntimeGitLabQueryCommands } from './runtime-gitlab-query-commands'
import type { RuntimeGitLabMutationCommands } from './runtime-gitlab-mutation-commands'

// Older runtime surfaces bind these methods at startup.
async function unsupported(): Promise<never> {
  throw new Error('GitLab is not supported in this build.')
}

export class LazyRuntimeGitLabQueryCommands {
  listGitLabRepoWorkItems: RuntimeGitLabQueryCommands['listGitLabRepoWorkItems'] = unsupported
  listGitLabRepoMRs: RuntimeGitLabQueryCommands['listGitLabRepoMRs'] = unsupported
  listGitLabRepoIssues: RuntimeGitLabQueryCommands['listGitLabRepoIssues'] = unsupported
  listGitLabRepoTodos: RuntimeGitLabQueryCommands['listGitLabRepoTodos'] = unsupported
  diagnoseGitLabAuth: RuntimeGitLabQueryCommands['diagnoseGitLabAuth'] = unsupported
  getGitLabRateLimit: RuntimeGitLabQueryCommands['getGitLabRateLimit'] = unsupported
  listGitLabRepoLabels: RuntimeGitLabQueryCommands['listGitLabRepoLabels'] = unsupported
  listGitLabRepoAssignableUsers: RuntimeGitLabQueryCommands['listGitLabRepoAssignableUsers'] =
    unsupported
  getGitLabRepoWorkItemDetails: RuntimeGitLabQueryCommands['getGitLabRepoWorkItemDetails'] =
    unsupported
  getGitLabRepoWorkItemByPath: RuntimeGitLabQueryCommands['getGitLabRepoWorkItemByPath'] =
    unsupported
}

export class LazyRuntimeGitLabMutationCommands {
  createGitLabRepoIssue: RuntimeGitLabMutationCommands['createGitLabRepoIssue'] = unsupported
  updateGitLabRepoIssue: RuntimeGitLabMutationCommands['updateGitLabRepoIssue'] = unsupported
  addGitLabRepoIssueComment: RuntimeGitLabMutationCommands['addGitLabRepoIssueComment'] =
    unsupported
  addGitLabRepoMRComment: RuntimeGitLabMutationCommands['addGitLabRepoMRComment'] = unsupported
  addGitLabRepoMRInlineComment: RuntimeGitLabMutationCommands['addGitLabRepoMRInlineComment'] =
    unsupported
  resolveGitLabRepoMRDiscussion: RuntimeGitLabMutationCommands['resolveGitLabRepoMRDiscussion'] =
    unsupported
  getGitLabRepoJobTrace: RuntimeGitLabMutationCommands['getGitLabRepoJobTrace'] = unsupported
  retryGitLabRepoJob: RuntimeGitLabMutationCommands['retryGitLabRepoJob'] = unsupported
  mergeGitLabRepoMR: RuntimeGitLabMutationCommands['mergeGitLabRepoMR'] = unsupported
  updateGitLabRepoMRState: RuntimeGitLabMutationCommands['updateGitLabRepoMRState'] = unsupported
  updateGitLabRepoMR: RuntimeGitLabMutationCommands['updateGitLabRepoMR'] = unsupported
  updateGitLabRepoMRReviewers: RuntimeGitLabMutationCommands['updateGitLabRepoMRReviewers'] =
    unsupported
}
