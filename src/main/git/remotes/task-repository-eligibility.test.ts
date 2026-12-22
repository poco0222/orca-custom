import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { detectHostedReviewProvider } from '../../source-control/forge-provider-detection'
import { listWorkItems } from '../../github/client/list/list-work-items'
import { _resetGitHubHostAuthCache } from '../../github/repositories/github-enterprise-repository'
import { gitExecFileAsync } from '../command-runner/git-exec-file'

const ghAuth = vi.hoisted((): { failure: string | undefined } => ({ failure: undefined }))

vi.mock('../command-runner/hosted-cli/gh-exec-file', () => ({
  ghExecFileAsync: async (args: string[]) => {
    if (args[0] === 'auth' && args[1] === 'status') {
      if (ghAuth.failure !== undefined) {
        throw Object.assign(new Error('GitHub auth check failed'), { stderr: ghAuth.failure })
      }
      return {
        stdout: '',
        stderr: 'Logged in to code.example.test account fixture (keyring)'
      }
    }
    throw new Error('Unexpected gh command')
  }
}))

afterEach(() => {
  vi.unstubAllEnvs()
  ghAuth.failure = undefined
  _resetGitHubHostAuthCache()
})

async function repoWithRemotes(remotes: Record<string, string>): Promise<string> {
  const repoPath = await mkdtemp(join(tmpdir(), 'orca-task-remote-'))
  onTestFinished(() => rm(repoPath, { recursive: true, force: true }))
  await gitExecFileAsync(['init', '--quiet'], { cwd: repoPath })
  for (const [name, url] of Object.entries(remotes)) {
    await gitExecFileAsync(['remote', 'add', name, url], { cwd: repoPath })
  }
  return repoPath
}

const gitLabOrigin = 'http://gitlab.example.test:8080/acme/widgets.git'
const mirror = 'http://mirror.example.test:3000/acme/widgets.git'

it.each([
  { login: 'signed into another host', failure: undefined },
  {
    login: 'signed out',
    failure: 'You are not logged into any GitHub hosts. To log in, run: gh auth login'
  }
])('excludes a public GitLab source and unrelated mirror with gh $login', async ({ failure }) => {
  ghAuth.failure = failure
  const repoPath = await repoWithRemotes({ origin: 'https://gitlab.com/acme/widgets.git', mirror })

  await expect(listWorkItems(repoPath)).resolves.toMatchObject({
    items: [],
    sources: { issues: null, prs: null, ineligible: true }
  })
})

it.each([
  {
    reason: 'only unknown remotes',
    origin: 'https://unknown.example.test/acme/widgets.git',
    mirror,
    authFailure: undefined
  },
  {
    reason: 'a known enterprise remote',
    origin: gitLabOrigin,
    mirror: 'https://code.example.test/acme/widgets.git',
    authFailure: undefined
  },
  {
    reason: 'a userless SSH alias that could not be expanded',
    origin: gitLabOrigin,
    mirror: 'orca-fixture-unexpanded-alias:acme/widgets.git',
    authFailure: undefined
  },
  {
    reason: 'a userless SSH alias with a leading slash that could not be expanded',
    origin: gitLabOrigin,
    mirror: 'orca-fixture-unexpanded-alias:/acme/widgets.git',
    authFailure: undefined
  },
  {
    reason: 'an enterprise auth inventory without output',
    origin: gitLabOrigin,
    mirror,
    authFailure: ''
  },
  {
    reason: 'a partial enterprise auth inventory that did not confirm the mirror host',
    origin: gitLabOrigin,
    mirror,
    authFailure:
      'Logged in to code.example.test account fixture (keyring)\nFailed to read other hosts'
  }
])('retains an unresolved GitHub row for $reason', async ({ origin, mirror, authFailure }) => {
  ghAuth.failure = authFailure
  const repoPath = await repoWithRemotes({ origin, mirror })

  const result = await listWorkItems(repoPath)
  expect(result.sources).toMatchObject({ issues: null, prs: null })
  expect(result.sources).not.toHaveProperty('ineligible')
})

it('requires a matching Gitea instance before routing an unknown remote to its API', async () => {
  const repoPath = await repoWithRemotes({ origin: gitLabOrigin })
  const context = { repoPath, executionHostId: 'local' as const }
  vi.stubEnv('ORCA_GITEA_API_BASE_URL', 'https://other.example.test')
  await expect(detectHostedReviewProvider(context)).resolves.toBe('unsupported')
  vi.stubEnv('ORCA_GITEA_API_BASE_URL', 'http://gitlab.example.test:8080/forge')
  await expect(detectHostedReviewProvider(context)).resolves.toBe('unsupported')
  vi.stubEnv('ORCA_GITEA_API_BASE_URL', 'http://gitlab.example.test:8080')
  await expect(detectHostedReviewProvider(context)).resolves.toBe('gitea')
})
