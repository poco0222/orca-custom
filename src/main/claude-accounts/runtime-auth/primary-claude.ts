import { AsyncLocalStorage } from 'node:async_hooks'
import { lstat, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { ClaudeRateLimitAccountsState } from '../../../shared/agent-accounts/managed-account-types'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { PRIMARY_CLAUDE_AUTH_KEYS } from '../../../shared/agent-accounts/claude/claude-profile-routing'

export const WORK_ID = 'orca-custom-work'
type Slot = { dir: string; launcher: string }
const bound = new AsyncLocalStorage<Slot>()
const dispatchSlot = new AsyncLocalStorage<boolean>()
export function withDispatchSlot<T>(work: boolean, run: () => T): T {
  if (work && !workSlot()) {
    throw new Error('Work environment unavailable')
  }
  return dispatchSlot.run(work, run)
}
let workSelected = false

export function workSlot(): Slot | undefined {
  return Reflect.get(process, 'orcaCustomClaudeWork')
}

export function nyClaudeHome(): string | undefined {
  return Reflect.get(process, 'orcaCustomClaudeDir')
}

export function selectedClaudeHome(): string | undefined {
  return (dispatchSlot.getStore() ?? workSelected) && workSlot() ? workSlot()!.dir : nyClaudeHome()
}

export function claudeSkillHome(): string | undefined {
  const home = bound.getStore()?.dir ?? selectedClaudeHome()
  return workSlot() ? checkedClaudeSlot(home ?? '').dir : home
}

export function checkedClaudeSlot(home: string): Slot {
  const work = workSlot()
  const slot =
    work && home === work.dir
      ? work
      : {
          dir: Reflect.get(process, 'orcaCustomClaudeDir'),
          launcher: Reflect.get(process, 'orcaCustomClaudeLauncher')
        }
  if (
    !work ||
    slot.dir !== home ||
    work.dir === nyClaudeHome() ||
    work.launcher === Reflect.get(process, 'orcaCustomClaudeLauncher')
  ) {
    throw new Error('Unknown Claude environment')
  }
  return slot
}

export async function validateClaudeSlot(home: string) {
  const slot = checkedClaudeSlot(home)
  const work = workSlot()
  const bin = dirname(slot.launcher)
  for (const path of [
    slot.dir,
    bin,
    slot.launcher,
    join(bin, slot === work ? 'claude-env' : 'claude-env-ny')
  ]) {
    const info = await lstat(path).catch(() => null)
    if (
      !info ||
      (await realpath(path).catch(() => null)) !== path ||
      info.uid !== process.getuid?.() ||
      info.mode & (slot === work && path === slot.dir ? 0o077 : 0o022) ||
      (path === bin || path === slot.dir
        ? !info.isDirectory()
        : !info.isFile() || info.nlink !== 1 || !(info.mode & 0o100))
    ) {
      throw new Error('Unsafe Claude environment')
    }
  }
  return slot
}

export function inClaudeHome<T>(home: string, run: () => T): T {
  return workSlot() ? bound.run(checkedClaudeSlot(home), run) : run()
}

export function slotState(): ClaudeRateLimitAccountsState {
  return {
    activeAccountId: workSelected ? WORK_ID : null,
    accounts: [
      {
        id: WORK_ID,
        email: 'Work',
        displayName: 'Work',
        managedAuthRuntime: 'host',
        authMethod: 'subscription-oauth',
        createdAt: 0,
        updatedAt: 0,
        lastAuthenticatedAt: 0,
        home: workSlot()!.dir
      }
    ],
    systemDefaultHome: nyClaudeHome()
  }
}

export async function selectSlot(id: string | null, listeners?: Set<() => void>) {
  if (id !== WORK_ID && id !== null) {
    throw new Error('Unknown Claude environment')
  }
  await validateClaudeSlot(id === WORK_ID ? workSlot()!.dir : nyClaudeHome()!)
  workSelected = id === WORK_ID
  listeners?.forEach((listener) => listener())
  return slotState()
}

// Only the packaged desktop bootstrap installs these non-environment properties.
export function primaryClaudeDir(): string | undefined {
  const dir = bound.getStore()?.dir ?? Reflect.get(process, 'orcaCustomClaudeDir')
  return typeof dir === 'string' ? dir : undefined
}

export function primaryClaudeLauncher(): string | undefined {
  if (!primaryClaudeDir()) {
    return undefined
  }
  const launcher = bound.getStore()?.launcher ?? Reflect.get(process, 'orcaCustomClaudeLauncher')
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

export function assertClaudeMutable() {
  if (workSlot()) {
    throw new Error('Read-only Claude environment')
  }
}
