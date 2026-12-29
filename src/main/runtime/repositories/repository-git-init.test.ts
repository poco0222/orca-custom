import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as runner from '../../git/command-runner/git-exec-file'
import { initializeCreatedGitRepo } from './repository-git-init'

let root: string
let target: string
let config: string
const identity = '[user]\n name = Test\n email = test@example.com\n'

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'orca-create-')))
  target = join(root, 'target')
  mkdirSync(target)
  config = join(root, 'gitconfig')
  writeFileSync(config, identity)
  vi.stubEnv('GIT_CONFIG_GLOBAL', config)
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
  for (const key of [
    'GIT_AUTHOR_NAME',
    'GIT_AUTHOR_EMAIL',
    'GIT_COMMITTER_NAME',
    'GIT_COMMITTER_EMAIL',
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_TEMPLATE_DIR',
    'EMAIL'
  ]) {
    vi.stubEnv(key, undefined)
  }
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

it.each([true, false])(
  'preserves concurrent writes and a published commit after a late failure (created=%s)',
  async (created) => {
    const run = runner.gitExecFileAsync
    vi.spyOn(runner, 'gitExecFileAsync').mockImplementation(async (args, options) => {
      const result = await run(args, options)
      if (args.includes('commit')) {
        writeFileSync(join(target, 'notes'), 'mine')
        writeFileSync(join(target, '.git', 'private'), 'keep')
        throw new Error('lost acknowledgement')
      }
      return result
    })
    expect(await initializeCreatedGitRepo(target, created)).toMatchObject({
      errorCode: 'initialCommitFailed'
    })
    expect(readFileSync(join(target, 'notes'), 'utf8')).toBe('mine')
    expect(readFileSync(join(target, '.git', 'private'), 'utf8')).toBe('keep')
    expect(
      execFileSync('git', ['log', '-1', '--format=%s'], { cwd: target, encoding: 'utf8' }).trim()
    ).toBe('Initial commit')
  }
)

it('allows only one initializer to commit in the same empty folder', async () => {
  const results = await Promise.all([
    initializeCreatedGitRepo(target, true),
    initializeCreatedGitRepo(target, false)
  ])
  expect(results.filter((value) => value === null)).toHaveLength(1)
  expect(
    execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: target, encoding: 'utf8' }).trim()
  ).toBe('1')
})

it('keeps an empty folder retryable with identity configured for its exact gitdir', async () => {
  writeFileSync(config, '[user]\n useConfigOnly = true\n')
  expect(await initializeCreatedGitRepo(target, false)).toMatchObject({
    errorCode: 'gitIdentityMissing'
  })
  expect(readdirSync(target)).toEqual([])
  writeFileSync(join(root, 'identity'), identity)
  writeFileSync(
    config,
    `[user]\n useConfigOnly = true\n[includeIf "gitdir:${target.replaceAll('\\', '/')}/.git"]\n path = identity\n`
  )
  expect(await initializeCreatedGitRepo(target, false)).toBeNull()
})

it('keeps a file written during identity lookup in a newly created folder', async () => {
  vi.spyOn(runner, 'gitExecFileAsync').mockImplementationOnce(async () => {
    writeFileSync(join(target, 'notes'), 'keep')
    throw new Error('Please tell me who you are')
  })
  expect(await initializeCreatedGitRepo(target, true)).toMatchObject({
    errorCode: 'gitIdentityMissing'
  })
  expect(readFileSync(join(target, 'notes'), 'utf8')).toBe('keep')
})

it('does not reinitialize a repository published after the caller checked for emptiness', async () => {
  execFileSync('git', ['init', '-q'], { cwd: target })
  execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'winner'], { cwd: target })
  expect(await initializeCreatedGitRepo(target, true)).toMatchObject({ errorCode: 'gitInitFailed' })
  expect(
    execFileSync('git', ['log', '-1', '--format=%s'], { cwd: target, encoding: 'utf8' }).trim()
  ).toBe('winner')
})

it.each(['init.templateDir', 'GIT_TEMPLATE_DIR'])(
  'uses identity provided only by %s',
  async (source) => {
    const template = join(root, 'template with spaces')
    mkdirSync(template)
    if (source === 'GIT_TEMPLATE_DIR') {
      vi.stubEnv('GIT_TEMPLATE_DIR', template)
      writeFileSync(config, '[user]\n useConfigOnly = true\n')
    } else {
      writeFileSync(
        config,
        `[user]\n useConfigOnly = true\n[init]\n templateDir = "${template.replaceAll('\\', '/')}"\n`
      )
    }
    expect(await initializeCreatedGitRepo(target, false)).toMatchObject({
      errorCode: 'gitIdentityMissing'
    })
    expect(readdirSync(target)).toEqual([])
    writeFileSync(join(template, 'config'), identity)
    expect(await initializeCreatedGitRepo(target, false)).toBeNull()
    expect(
      execFileSync('git', ['log', '-1', '--format=%ae %ce'], {
        cwd: target,
        encoding: 'utf8'
      }).trim()
    ).toBe('test@example.com test@example.com')
  }
)
