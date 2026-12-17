import {
  selectedClaudeHome,
  checkedClaudeSlot,
  validateClaudeSlot,
  workSlot,
  primaryClaudeLauncher
} from '../../runtime-auth/primary-claude'
import { realpath, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { isDirectory } from '../claude-profile-homes'
// Keep the router setup graph out of scan workers.
import type { ClaudeProfileRouter } from './claude-profile-router'
import type { ClaudeWslProfileRouter } from '../wsl/claude-profile-wsl-router'
import type { ClaudeAccountSelectionTarget } from '../../selection/runtime-selection'
import type { ClaudeObservedConfigDirs } from './claude-observed-config-dirs'

let installed: ClaudeProfileRouter | undefined

/** Installed only in the desktop process. */
export function installClaudeProfileRouter(router: ClaudeProfileRouter | undefined): void {
  installed = router
}

export function getClaudeProfileRouter(): ClaudeProfileRouter | undefined {
  return installed
}

let installedObserved: ClaudeObservedConfigDirs | undefined

export function installClaudeObservedConfigDirs(dirs: ClaudeObservedConfigDirs | undefined): void {
  installedObserved = dirs
}

export function getClaudeObservedConfigDirs(): ClaudeObservedConfigDirs | undefined {
  return installedObserved
}

let installedWsl: ClaudeWslProfileRouter | undefined

export function installClaudeWslProfileRouter(router: ClaudeWslProfileRouter | undefined): void {
  installedWsl = router
}

export function getClaudeWslProfileRouter(): ClaudeWslProfileRouter | undefined {
  return installedWsl
}

export function withClaudeProfileTerminalEnv<Env extends Record<string, string> | undefined>(
  env: Env,
  target: ClaudeAccountSelectionTarget
): Env | Record<string, string> {
  const isolated = selectedClaudeHome()
  if (isolated && target.runtime !== 'wsl') {
    return {
      ...env,
      ORCA_CLAUDE_USER_CONFIG_DIR: isolated,
      ORCA_CLAUDE_LAUNCHER: workSlot()
        ? checkedClaudeSlot(isolated).launcher
        : primaryClaudeLauncher()!
    }
  }
  const profileEnv = installed?.terminalEnv(target)
  return profileEnv ? { ...env, ...profileEnv } : env
}

/** The user's CLAUDE_CONFIG_DIR from the login shell, folders Orca saw Claude use, and account homes. */
export function claudeProfileHistoryDirs(surface: 'projects' | 'transcripts'): string[] {
  const homes = [
    workSlot()?.dir,
    selectedClaudeHome(),
    Reflect.get(process, 'orcaCustomClaudeDir'),
    installed?.userConfigDir(),
    ...(installedObserved?.list() ?? []),
    ...(installed?.accountHomes() ?? [])
  ].filter((home): home is string => Boolean(home))
  const dirs = homes.map((home) => join(home, surface)).filter(isDirectory)
  return dirs.filter((dir, index) => dirs.indexOf(dir) === index)
}

export async function prepareClaudeTerminalEnv(
  env: Record<string, string> | undefined,
  target: ClaudeAccountSelectionTarget,
  launch: boolean
) {
  const result = withClaudeProfileTerminalEnv(env, target)
  const path = env?.ORCA_CUSTOM_CLAUDE_TRANSCRIPT
  if (!workSlot() || target.runtime === 'wsl' || (!launch && path === undefined)) {
    return result
  }
  const copy = { ...result }
  delete copy.ORCA_CUSTOM_CLAUDE_TRANSCRIPT
  let home = copy.ORCA_CLAUDE_USER_CONFIG_DIR
  if (path !== undefined) {
    const roots: string[] = [Reflect.get(process, 'orcaCustomClaudeDir'), workSlot()!.dir]
    home = roots.find((root) => path.startsWith(`${root}/projects/`)) ?? ''
    const info = home && path.endsWith('.jsonl') ? await lstat(path).catch(() => null) : null
    if (
      !info?.isFile() ||
      info.nlink !== 1 ||
      info.uid !== process.getuid?.() ||
      (await realpath(path).catch(() => null)) !== path
    ) {
      throw new Error('Claude resume account unavailable')
    }
  }
  const slot = await validateClaudeSlot(home)
  return { ...copy, ORCA_CLAUDE_USER_CONFIG_DIR: slot.dir, ORCA_CLAUDE_LAUNCHER: slot.launcher }
}
