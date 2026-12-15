import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getPosixClaudeShellFunction } from '../../../shared/shell/launch/agents/claude-shell-function'
import { ClaudeAgentViewService } from '../../claude/agent-view/agent-view-service'
import { reconcileClaudeAgentViewConfig } from '../../claude/agent-view/agent-view-config'
import { applyAgentWorkspaceTrust } from '../../agent-launch/trust/agent-workspace-trust'
import { ClaudeProfileRouter } from '../profiles/routing/claude-profile-router'
import { isClaudeLaunchCommand } from '../../ipc/pty/host-env/fresh-spawn-routing'
import { withClaudeProfileTerminalEnv } from '../profiles/routing/claude-profile-installed-router'
import { prepareLocalCommitMessageAgentEnv } from '../../text-generation/execution/commit-message-agent-environment'
import { resolveClaudeStructuredInvocation } from '../../claude/structured/launch/claude-structured-launch-resolution'
import { buildClaudeChildProcessEnv } from '../../claude/child-process/claude-child-process-environment'
import { getClaudePluginMetadataPaths } from '../../skills/discovery/claude-plugin-skill-sources'
import { buildSkillDiscoverySources } from '../../skills/discovery/skill-discovery-sources'
import { createClaudeCommandCatalogProbe } from '../../claude/command-catalog/claude-command-catalog-probe'
import { findOwnAgentCli } from '../../agent-cli-update/agent-cli-own-install'
import { structuredAgentRuntimeMetadata } from '../../runtime/agent-session/installation/structured-agent-runtime-metadata'
import { resolveAgentLaunchCommand } from '../../../shared/agent-launch/startup/tui-agent-launch-command'
import { buildAgentResumeStartupPlan } from '../../../shared/agent-launch/startup/tui-agent-resume-startup'
import { runGenerationRequest } from '../../text-generation/agent-generation-request'
import { discoverModelsLocal } from '../../text-generation/models/commit-message-model-discovery'
import type { SourceControlAgentSpawnInput } from '../../text-generation/source-control-text-generation-types'
import { primaryClaudeDir, primaryClaudeLauncher, primaryClaudeCommand } from './primary-claude'

vi.mock('../../../shared/custom-build', () => ({ CUSTOM_BUILD: true }))

vi.mock('../../rate-limits/providers/claude/claude-oauth-credentials', () => ({
  readClaudeOAuthCredentials: async (args: {
    credentialsFileConfigDir: string
    keychainConfigDir: string
  }) => {
    expect(args.credentialsFileConfigDir).toBe(primaryClaudeDir())
    expect(args.keychainConfigDir).toBe(primaryClaudeDir())
    return {}
  }
}))

describe.skipIf(process.platform !== 'darwin')('primary desktop Claude', () => {
  let root: string, privateDir: string, launcher: string, bare: string
  let env: Record<string, string>
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'primary-claude-'))
    privateDir = join(root, 'private config')
    bare = join(root, '.claude')
    launcher = join(root, "owner's dedicated entry")
    mkdirSync(privateDir)
    mkdirSync(bare)
    writeFileSync(join(root, 'claude'), '#!/bin/sh\nexit 99\n', { mode: 0o700 })
    writeFileSync(
      launcher,
      '#!/bin/sh\n[ -z "$ANTHROPIC_API_KEY$ANTHROPIC_BASE_URL$CLAUDE_CODE_OAUTH_TOKEN$CLAUDE_CODE_USE_VERTEX$ANTHROPIC_CUSTOM_HEADERS" ] || exit 98\nprintf "%s\\n" "$CLAUDE_CONFIG_DIR" "$1"\n',
      { mode: 0o700 }
    )
    Reflect.set(process, 'orcaCustomClaudeDir', privateDir)
    Reflect.set(process, 'orcaCustomClaudeLauncher', launcher)
    env = {
      HOME: root,
      PATH: `${root}:/usr/bin:/bin`,
      CLAUDE_CONFIG_DIR: bare,
      ANTHROPIC_API_KEY: 'fixture',
      CLAUDE_CODE_USE_VERTEX: '1',
      CLAUDE_CODE_OAUTH_TOKEN: 'fixture',
      ANTHROPIC_BASE_URL: 'fixture',
      ANTHROPIC_CUSTOM_HEADERS: 'fixture'
    }
  })
  afterEach(() => {
    Reflect.deleteProperty(process, 'orcaCustomClaudeDir')
    Reflect.deleteProperty(process, 'orcaCustomClaudeLauncher')
    rmSync(root, { recursive: true, force: true })
  })
  it('keeps Agent View, trust and local discovery in the registered directory', async () => {
    const service = new ClaudeAgentViewService(root, {
      loginEnv: async () => env,
      listProfiles: async () => [bare],
      claudeOnPath: async () => true,
      reconcileConfig: reconcileClaudeAgentViewConfig,
      ensurePlugin: async () => root
    })
    await service.reconcile({ agentDefaultEnv: { claude: env } })
    await service.prepareProfile(bare)
    expect(service.read(bare)?.configDir).toBe(privateDir)
    expect(readdirSync(privateDir)).toEqual(
      expect.arrayContaining(['keybindings.json', 'orca-agent-view.json'])
    )
    await service.reconcile({ claudeSubagentNavigationEnabled: false })
    mkdirSync(join(root, 'workspace'))
    await applyAgentWorkspaceTrust('claude', join(root, 'workspace'), {
      env,
      envIsComplete: true,
      claudeAuth: null,
      wslDistro: null,
      connectionId: null
    })
    expect(existsSync(join(privateDir, '.claude.json'))).toBe(true)
    expect(existsSync(join(root, '.claude.json'))).toBe(false)
    expect(readdirSync(bare)).toEqual([])
    expect(getClaudePluginMetadataPaths(root, root).installedPlugins).toBe(
      join(privateDir, 'plugins', 'installed_plugins.json')
    )
    expect(
      buildSkillDiscoverySources({ homeDir: root, cwd: root })
        .filter((s) => s.id.startsWith('home-claude'))
        .map((s) => s.path)
    ).toEqual([join(privateDir, 'skills')])
  })
  it.each(['/bin/bash', '/bin/zsh'])('uses only the private child after login in %s', (shell) => {
    const overlay: NodeJS.ProcessEnv = withClaudeProfileTerminalEnv({}, { runtime: 'host' })
    expect(overlay.CLAUDE_CONFIG_DIR).toBeUndefined()
    const run = () =>
      spawnSync(
        shell,
        [
          ...(shell.endsWith('zsh') ? ['-f'] : ['--norc']),
          '-c',
          `function claude { return 97; }\n${getPosixClaudeShellFunction()}\nclaude hello || exit $?\nprintf "%s\\n" "$CLAUDE_CONFIG_DIR"`
        ],
        { env: { ...env, ...overlay }, encoding: 'utf8' }
      )
    expect(run().stdout).toBe(`${privateDir}\nhello\n${bare}\n`)
    rmSync(launcher)
    expect(run().status).toBe(126)
  })
  it('keeps the official system route on the private login without publishing an account pointer', async () => {
    const router = new ClaudeProfileRouter({
      userHome: root,
      dataRoot: root,
      env,
      getSettings: () => ({
        claudeManagedAccounts: [],
        activeClaudeManagedAccountId: null,
        agentStatusHooksEnabled: false,
        disabledTuiAgents: []
      })
    })
    expect(router.systemDefaultHome()).toBe(privateDir)
    const login = await router.prepareLaunch()
    expect(login.configDir).toBe(privateDir)
    expect(login.envPatch).toEqual({ CLAUDE_CONFIG_DIR: privateDir })
    expect(router.accountUsagePreparation('claude-system-default').envPatch).toEqual(login.envPatch)
    expect(existsSync(router.pointerPath)).toBe(false)
    expect(withClaudeProfileTerminalEnv(env, { runtime: 'wsl' })).toBe(env)
  })
  it('never offers a private wrapper or a PATH fallback as an updatable CLI', async () => {
    expect(await findOwnAgentCli('claude', {})).toBeNull()
    expect(await findOwnAgentCli('claude', { agentCmdOverrides: { claude: launcher } })).toBeNull()
  })
  it('pins bot and availability resolution without mutating the host environment', async () => {
    const program = structuredAgentRuntimeMetadata('claude')!.chatProgram!
    for (const settings of [{}, { agentCmdOverrides: { claude: 'claude' } }]) {
      const launch = await program.resolve(env, settings)
      expect(launch.command).toBe(launcher)
      expect(launch.prefixArgs).toEqual([])
      expect(launch.env.CLAUDE_CONFIG_DIR).toBe(privateDir)
      expect(launch.env.ANTHROPIC_API_KEY).toBeUndefined()
      expect(env.ANTHROPIC_API_KEY).toBe('fixture')
    }
    expect(program.installable?.()).toBe(false)
    rmSync(launcher)
    await expect(program.resolve(env, {})).rejects.toThrow()
  })
  it.each(['/bin/bash', '/bin/zsh'])(
    'routes local TUI commands through the same private function in %s',
    (shell) => {
      const input = {
        agent: 'claude',
        platform: 'darwin',
        shell: 'posix',
        cmdOverrides: { claude: launcher },
        agentArgs: 'hello'
      } as const
      const local = resolveAgentLaunchCommand(input)
      const remote = resolveAgentLaunchCommand({ ...input, isRemote: true })
      expect(remote.ok && remote.command).toBe(`${launcher} 'hello'`)
      const resume = buildAgentResumeStartupPlan({
        ...input,
        agentCommand: 'claude',
        agentArgs: '--resume stale --continue',
        providerSession: { key: 'session_id', id: 'example' }
      })
      expect(local.ok && local.command).toBe("__orca_primary_claude -- claude 'hello'")
      expect(resume?.launchCommand).toContain('__orca_primary_claude -- claude')
      expect(resume?.launchCommand).not.toContain('stale')
      expect(resume?.launchCommand).toContain('example')
      expect(isClaudeLaunchCommand(resume?.launchCommand)).toBe(true)
      const plugin = join(root, 'fallback')
      mkdirSync(join(plugin, 'hooks'), { recursive: true })
      writeFileSync(join(plugin, 'hooks/hooks.json'), '{}')
      writeFileSync(
        launcher,
        '#!/bin/sh\n[ -z "$ANTHROPIC_API_KEY$CLAUDE_CODE_OAUTH_TOKEN" ] || exit 98\nprintf "%s\\n" "$CLAUDE_CONFIG_DIR" "$1" "$CLAUDE_CODE_FORCE_TERMINAL_IMAGES" "$CLAUDE_CODE_PLUGIN_DIRS"\n',
        { mode: 0o700 }
      )
      const run = () =>
        spawnSync(
          shell,
          [
            shell.endsWith('zsh') ? '-f' : '--norc',
            '-c',
            `${getPosixClaudeShellFunction()}\n${local.ok && local.command}`
          ],
          {
            env: {
              ...env,
              ...withClaudeProfileTerminalEnv({}, { runtime: 'host' }),
              ORCA_IMAGE_PROTOCOL: 'kitty',
              ORCA_CLAUDE_HOOK_PLUGIN_DIR: plugin
            },
            encoding: 'utf8'
          }
        )
      expect(run().stdout).toBe(`${privateDir}\nhello\n1\n${plugin}\n`)
      rmSync(launcher)
      expect(run().status).toBe(126)
    }
  )
  it('pins command catalog discovery before any credential lookup', async () => {
    const probe = createClaudeCommandCatalogProbe({
      resolveInheritedEnv: async () => env,
      resolveEnv: () => env,
      resolveCommand: () => ({ command: 'claude', prefixArgs: [] }),
      resolveAuthPolicy: () => ({ account: 'system' })
    })
    await expect(
      probe({
        cwd: root,
        accountHomePath: bare,
        discovery: async (launch) => {
          expect(launch.command).toBe(launcher)
          expect(launch.env.CLAUDE_CONFIG_DIR).toBe(privateDir)
          expect(launch.env.ANTHROPIC_API_KEY).toBeUndefined()
          throw new Error('synthetic discovery complete')
        }
      })
    ).rejects.toThrow('synthetic discovery complete')
  })
  it('pins child and background commands after overrides without mutating other providers', async () => {
    const invocation = await resolveClaudeStructuredInvocation(
      {
        resolveInheritedEnv: async () => env,
        resolveEnv: () => env,
        resolveCommand: () => ({ command: 'claude', prefixArgs: [] }),
        resolveAuthPolicy: () => ({ account: 'system' })
      },
      () => ({ ...env })
    )
    expect(invocation.command).toBe(launcher)
    const local = await prepareLocalCommitMessageAgentEnv('claude', {
      resolveBaseEnvironment: async () => env
    })
    const attempts: SourceControlAgentSpawnInput[] = []
    const spawnAgent = (input: SourceControlAgentSpawnInput) => {
      attempts.push(input)
      return spawn(launcher, ['hello'], { env: input.env })
    }
    const agentCommandOverride = 'ANTHROPIC_API_KEY=fixture claude --unsafe-fixture'
    await runGenerationRequest({
      params: { agentId: 'claude', model: 'sonnet', agentCommandOverride },
      prompt: 'test',
      target: { kind: 'local', cwd: root, env },
      operation: 'commit-message',
      spawnAgent
    })
    await discoverModelsLocal({
      agentId: 'claude',
      env,
      agentCommandOverride,
      options: { cwd: root },
      backslash: 'escape',
      spawnAgent
    })
    expect(attempts.map((a) => a.binary)).toEqual([launcher, launcher])
    for (const attempt of attempts) {
      expect(attempt.args).not.toContain('--unsafe-fixture')
      expect(attempt.commandEnv?.ANTHROPIC_API_KEY).toBeUndefined()
    }
    for (const child of [
      invocation.env,
      local.ok && local.env,
      ...attempts.map((a) => a.env),
      buildClaudeChildProcessEnv(env, { inheritedEnv: env })
    ]) {
      if (!child) {
        throw new Error('missing child environment')
      }
      expect(spawnSync(launcher, ['hello'], { env: child, encoding: 'utf8' }).stdout).toBe(
        `${privateDir}\nhello\n`
      )
    }
    expect(env.CLAUDE_CONFIG_DIR).toBe(bare)
    const other = await prepareLocalCommitMessageAgentEnv('codex', {
      resolveBaseEnvironment: async () => env
    })
    expect(other.ok && other.env?.ANTHROPIC_API_KEY).toBe('fixture')
    expect(primaryClaudeCommand('claude', env, 'guest')).toBeUndefined()
    Reflect.deleteProperty(process, 'orcaCustomClaudeLauncher')
    expect(() => primaryClaudeLauncher()).toThrow()
  })
})
