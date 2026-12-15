import {
  customHelperName,
  customMacHelper,
  customLaunchArgs,
  customHelperPath,
  verifyCustomLauncher
} from '../macos-native/custom-helper'
import { runProcess } from '@orca/process-host'
import type {
  ComputerUsePermissionId,
  ComputerUsePermissionStatus,
  ComputerUsePermissionStatusResult
} from '../../../shared/computer/computer-use-permissions-types'
import {
  resolveMacOSComputerUseAppPath,
  resolveMacOSComputerUseExecutablePath
} from '../macos-native/macos-native-provider-paths'
import { RuntimeClientError } from '../runtime-client-error'

// Covers both settled TCC reads (up to ~2 s each, run in parallel) with room for a slow spawn.
const PERMISSION_STATUS_HELPER_TIMEOUT_MS = 10_000

type HelperPermissionStatus = Partial<
  Record<ComputerUsePermissionId, ComputerUsePermissionStatus> & { sessionLocked: boolean }
>

// onHelperSpawn fires when the helper actually starts, so launch budgets measure real spawns.
export function getComputerUsePermissionStatus(
  onHelperSpawn: () => void = () => {}
): Promise<ComputerUsePermissionStatusResult> {
  return getComputerUsePermissionStatusAsync(onHelperSpawn)
}

async function getComputerUsePermissionStatusAsync(
  onHelperSpawn: () => void
): Promise<ComputerUsePermissionStatusResult> {
  if (process.platform !== 'darwin') {
    return { ...unsupportedStatus(), helperUnavailableReason: null }
  }

  const helperAppPath = resolveMacOSComputerUseAppPath()
  const executablePath = resolveMacOSComputerUseExecutablePath()
  const unavailableReason = resolveComputerUseHelperUnavailableReason()
  if (!helperAppPath || !executablePath || unavailableReason) {
    return createUnavailablePermissionStatus(
      unavailableReason ?? 'Orca Computer Use.app was not found',
      customMacHelper ? null : helperAppPath
    )
  }

  const raw = await readPermissionStatusFromHelper(executablePath, onHelperSpawn)

  return {
    platform: process.platform,
    helperAppPath: customMacHelper ? customHelperPath() : helperAppPath,
    helperUnavailableReason: null,
    permissions: [
      { id: 'accessibility', status: raw.accessibility ?? 'not-granted' },
      { id: 'screenshots', status: raw.screenshots ?? 'not-granted' }
    ],
    sessionLocked: raw.sessionLocked === true
  }
}

// Answers from the bundle layout alone, without launching the helper.
export function resolveComputerUseHelperUnavailableReason(): string | null {
  const helperAppPath = resolveMacOSComputerUseAppPath()
  if (!helperAppPath) {
    return 'Orca Computer Use.app was not found'
  }
  if (!resolveMacOSComputerUseExecutablePath()) {
    return `${helperAppPath}/Contents/MacOS/orca-computer-use-macos was not found`
  }
  return null
}

function createUnavailablePermissionStatus(
  reason: string,
  helperAppPath: string | null
): ComputerUsePermissionStatusResult {
  return {
    platform: process.platform,
    helperAppPath,
    helperUnavailableReason: reason,
    permissions: [
      { id: 'accessibility', status: 'not-granted' },
      { id: 'screenshots', status: 'not-granted' }
    ]
  }
}

async function readPermissionStatusFromHelper(
  executablePath: string,
  onHelperSpawn: () => void
): Promise<HelperPermissionStatus> {
  if (customMacHelper) {
    await verifyCustomLauncher(executablePath)
  }
  const args = ['--permission-status']
  const probe = runProcess({
    program: executablePath,
    args: customMacHelper ? customLaunchArgs(args) : args,
    timeoutMs: PERMISSION_STATUS_HELPER_TIMEOUT_MS,
    maxOutputBytes: 64 * 1024,
    stdio: ['ignore', 'pipe', 'pipe']
  })
  onHelperSpawn()
  const result = await probe.catch(() => {
    throw new RuntimeClientError(
      'accessibility_error',
      'Could not check permissions: failed to launch helper'
    )
  })
  if (result.timedOut) {
    throw new RuntimeClientError('accessibility_error', 'Timed out checking permissions')
  }
  if (result.code !== 0) {
    const detail = result.stderr.trim() || `exit ${result.code ?? result.signal ?? 'unknown'}`
    throw new RuntimeClientError('accessibility_error', `Could not check permissions: ${detail}`)
  }
  const status: HelperPermissionStatus = JSON.parse(result.stdout)
  return status
}

export function unsupportedStatus(): Pick<
  ComputerUsePermissionStatusResult,
  'platform' | 'helperAppPath' | 'permissions'
> {
  return {
    platform: process.platform,
    helperAppPath: null,
    permissions: [
      { id: 'accessibility', status: 'unsupported' },
      { id: 'screenshots', status: 'unsupported' }
    ]
  }
}

export function nextPermissionStep(
  permissions: ComputerUsePermissionStatusResult['permissions']
): string | null {
  const missing = permissions.find((permission) => permission.status !== 'granted')
  if (!missing) {
    return null
  }
  return `Grant ${missing.id === 'accessibility' ? 'Accessibility' : 'Screen Recording'} to ${customMacHelper ? customHelperName : 'Orca Computer Use'}, then retry get-app-state.`
}
