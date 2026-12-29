import { lstat, mkdir, rmdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import {
  repoCreateFailure,
  type RepoCreateFailure
} from '../../../shared/repository/creation/repo-create-failure-copy'
import { gitExecFileAsync } from '../../git/command-runner/git-exec-file'

async function checkIdentity(options: { cwd: string; hostGit: true }): Promise<void> {
  const check = async (extra: string[]): Promise<void> => {
    for (const identity of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) {
      await gitExecFileAsync(['--git-dir=.git', ...extra, 'var', identity], options)
    }
  }
  try {
    await check([])
  } catch (error) {
    // git init copies the template config into .git, where it may supply the only identity.
    const template =
      process.env.GIT_TEMPLATE_DIR ??
      (
        await gitExecFileAsync(
          ['--git-dir=.git', 'config', '--path', '--get', 'init.templateDir'],
          options
        ).catch(() => null)
      )?.stdout.replace(/\r?\n$/, '')
    if (!template) {
      throw error
    }
    const config = template.startsWith('/')
      ? `${template}/config`
      : resolve(options.cwd, template, 'config')
    await check(['-c', `include.path=${config}`]).catch(() => {
      throw error
    })
  }
}

export async function initializeCreatedGitRepo(
  targetPath: string,
  createdDir: boolean
): Promise<RepoCreateFailure | null> {
  let step: 'identity' | 'init' | 'commit' = 'identity'
  // Host Git on purpose: the new repo has no project yet, even inside one.
  const options = { cwd: targetPath, hostGit: true } as const
  const original = createdDir ? await lstat(targetPath, { bigint: true }).catch(() => null) : null
  try {
    // Resolve includeIf against the final gitdir without creating metadata or inheriting a parent repo.
    await checkIdentity(options)
    step = 'init'
    // git init alone happily reinitializes a concurrent winner. Claim the directory exclusively.
    await mkdir(join(targetPath, '.git'))
    await gitExecFileAsync(['init'], options)
    step = 'commit'
    await gitExecFileAsync(
      ['--git-dir=.git', 'commit', '--allow-empty', '-m', 'Initial commit'],
      options
    )
    return null
  } catch (error) {
    // Even a failed commit can have published objects, refs or hook output. Never remove .git.
    if (step === 'identity' && original?.isDirectory() && original.ino !== 0n) {
      const current = await lstat(targetPath, { bigint: true }).catch(() => null)
      if (current?.dev === original.dev && current.ino === original.ino) {
        await rmdir(targetPath).catch(() => {})
      }
    }
    const message = error instanceof Error ? error.message : String(error)
    if (step !== 'init' && /Please tell me who you are|user\.name|user\.email/i.test(message)) {
      return repoCreateFailure('gitIdentityMissing')
    }
    return repoCreateFailure(step === 'commit' ? 'initialCommitFailed' : 'gitInitFailed', {
      detail: message
    })
  }
}
