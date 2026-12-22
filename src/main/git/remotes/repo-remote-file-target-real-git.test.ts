import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getRemoteFileUrl } from './repo-remote-queries'

describe('getRemoteFileUrl for slashed branches with unpushed commits (real Git)', () => {
  const tempPaths: string[] = []

  afterEach(() => {
    vi.unstubAllEnvs()
    for (const path of tempPaths.splice(0)) {
      rmSync(path, { recursive: true, force: true })
    }
  })

  function createRepo(remoteUrl: string, branch = 'feature/x') {
    const root = mkdtempSync(join(tmpdir(), 'orca-remote-file-target-'))
    tempPaths.push(root)
    const repoPath = join(root, 'repo')
    vi.stubEnv('GIT_CONFIG_GLOBAL', join(root, 'no-global-gitconfig'))
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
    const git = (...args: string[]): string =>
      execFileSync('git', args, { cwd: repoPath, encoding: 'utf8' }).trim()
    execFileSync('git', ['init', '-q', '-b', branch, repoPath])
    git('config', 'user.name', 'Orca Test')
    git('config', 'user.email', 'orca@example.com')
    git('remote', 'add', 'origin', remoteUrl)
    writeFileSync(join(repoPath, 'file.ts'), 'one\n')
    git('add', 'file.ts')
    git('commit', '-q', '-m', 'pushed')
    const pushedSha = git('rev-parse', 'HEAD')
    git('update-ref', `refs/remotes/origin/${branch}`, pushedSha)
    git('config', `branch.${branch}.remote`, 'origin')
    git('config', `branch.${branch}.merge`, `refs/heads/${branch}`)
    writeFileSync(join(repoPath, 'file.ts'), 'two\n')
    git('commit', '-q', '-am', 'unpushed')
    return { repoPath }
  }

  it.each(['git@bitbucket.org:team/repo.git', 'git@gitlab.com:team/repo.git'])(
    'does not offer provider links for %s',
    async (remoteUrl) => {
      const { repoPath } = createRepo(remoteUrl)
      await expect(getRemoteFileUrl(repoPath, 'file.ts', 1)).resolves.toBeNull()
    }
  )

  it('keeps the GitHub branch name', async () => {
    const { repoPath } = createRepo('git@github.com:team/repo.git')
    await expect(getRemoteFileUrl(repoPath, 'file.ts', 1)).resolves.toBe(
      'https://github.com/team/repo/blob/feature%2Fx/file.ts#L1'
    )
  })

  it.skipIf(process.platform === 'win32')(
    'links a POSIX file whose name has a backslash to that file, not a folder',
    async () => {
      const { repoPath } = createRepo('git@github.com:team/repo.git', 'topic')

      await expect(getRemoteFileUrl(repoPath, 'docs\\guide.ts', 1)).resolves.toBe(
        'https://github.com/team/repo/blob/topic/docs%5Cguide.ts#L1'
      )
    }
  )
})
