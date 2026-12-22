import type { ExecutionHostId } from '../../shared/execution-host/execution-host'
import type { HostedReviewProvider } from '../../shared/source-control/hosted-review/hosted-review-contracts'
import type { HostedReviewCreationProvider } from '../../shared/source-control/hosted-review/hosted-review-creation-providers'
import { getEnterpriseGitHubRepoSlug } from '../github/repositories/github-enterprise-repository'
import { acquire, release } from '../github/execution/github-operation-slots'
import { extractExecError } from '../git/command-runner/process-capture/exec-error'
import { ghExecFileAsync } from '../git/command-runner/hosted-cli/gh-exec-file'
import { hostedReviewSshConnectionId } from './hosted-review-execution-host'
import {
  getHostedReviewLocalGitOptions,
  type HostedReviewExecutionOptions
} from './hosted-review-git-options'

async function isGitHubAuthenticated(
  repoPath: string,
  connectionId: string | null,
  options: HostedReviewExecutionOptions = {}
): Promise<boolean> {
  // Enterprise resolution already proved host authentication; avoid a redundant probe (#8312).
  if (await getEnterpriseGitHubRepoSlug(repoPath, connectionId, options)) {
    return true
  }
  await acquire()
  try {
    // Scope rate-limit breaker to the probed github.com host, independent of GH_HOST.
    const execOptions = connectionId
      ? { host: 'github.com' }
      : { cwd: repoPath, ...getHostedReviewLocalGitOptions(options), host: 'github.com' }
    try {
      await ghExecFileAsync(['auth', 'status', '--hostname', 'github.com', '--active'], execOptions)
      return true
    } catch (error) {
      const { stderr } = extractExecError(error)
      if (/unknown flag:\s*--active/i.test(stderr)) {
        await ghExecFileAsync(['auth', 'status', '--hostname', 'github.com'], execOptions)
        return true
      }
      return false
    }
  } catch {
    return false
  } finally {
    release()
  }
}

export function reviewCopy(provider: HostedReviewProvider): {
  shortLabel: 'PR' | 'MR'
  reviewLabel: 'pull request' | 'merge request'
  providerName: string
  authInstruction: string
} {
  if (provider === 'gitea') {
    return {
      shortLabel: 'PR',
      reviewLabel: 'pull request',
      providerName: 'Gitea',
      authInstruction: 'Set ORCA_GITEA_TOKEN and Gitea server URL in Settings > Integrations'
    }
  }
  return {
    shortLabel: 'PR',
    reviewLabel: 'pull request',
    providerName: 'GitHub',
    authInstruction: 'Run gh auth login'
  }
}

export async function isProviderAuthenticated(
  provider: HostedReviewCreationProvider,
  repoPath: string,
  executionHostId: ExecutionHostId,
  options: HostedReviewExecutionOptions = {}
): Promise<boolean> {
  if (provider === 'gitea') {
    return (await import('../gitea/pull-request-creation')).isGiteaReviewCreationAuthenticated()
  }
  if (provider !== 'github') {
    return false
  }
  return isGitHubAuthenticated(repoPath, hostedReviewSshConnectionId(executionHostId), options)
}
