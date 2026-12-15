import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { PRIMARY_CLAUDE_AUTH_KEYS } from '../../../shared/agent-accounts/claude/claude-profile-routing'

// Only the packaged desktop bootstrap installs these non-environment properties.
export function primaryClaudeDir(): string | undefined {
  const dir = Reflect.get(process, 'orcaCustomClaudeDir')
  return typeof dir === 'string' ? dir : undefined
}

export function primaryClaudeLauncher(): string | undefined {
  if (!primaryClaudeDir()) {
    return undefined
  }
  const launcher = Reflect.get(process, 'orcaCustomClaudeLauncher')
  if (typeof launcher !== 'string' || !launcher.startsWith('/')) {
    throw new Error('Dedicated Claude launcher unavailable')
  }
  return launcher
}

// Apply after merging the login shell, settings and per-launch environment.
export function pinClaudeEnv<T extends NodeJS.ProcessEnv>(env: T): T {
  const dir = primaryClaudeDir()
  if (dir) {
    for (const key of PRIMARY_CLAUDE_AUTH_KEYS) {
      delete env[key]
    }
    Object.assign(env, { CLAUDE_CONFIG_DIR: dir })
  }
  return env
}

export function primaryClaudeCommand<T extends NodeJS.ProcessEnv>(
  agent: string,
  env: T,
  wslDistro?: string | null
) {
  const binary = agent === 'claude' && !wslDistro && primaryClaudeLauncher()
  return binary
    ? { binary, agentCommandOverride: quotePosixShell(binary), env: pinClaudeEnv({ ...env }) }
    : undefined
}

export function pinClaudeLoginEnv(
  config: { wslDistro: string | null; windowsPath: string },
  env: NodeJS.ProcessEnv
): NodeJS.ProcessEnv {
  const isolated = primaryClaudeDir()
  if (!isolated || config.wslDistro) {
    return env
  }
  if (config.windowsPath !== isolated) {
    throw new Error('Claude sign-in requires the dedicated launcher')
  }
  return pinClaudeEnv(env)
}
