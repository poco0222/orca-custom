import { lstat, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { reapMacOSProviderProcess } from './macos-native-provider-process-reaping'
import { runProcess, spawnProcess } from '@orca/process-host'
import { CUSTOM_BUILD } from '../../../shared/custom-build'
import { RuntimeClientError } from '../runtime-client-error'

export const customMacHelper = CUSTOM_BUILD && process.platform === 'darwin'
export const customHelperName = 'Orca Custom Computer Use'

export function customHelperPath(): string {
  return join(
    homedir(),
    'Library',
    'Application Support',
    `${customHelperName}.noindex`,
    `${customHelperName}.app`
  )
}

// Only the signed embedded launcher may provision and supervise the independent TCC client.
export async function verifyCustomLauncher(executable?: string): Promise<string> {
  const bundle = join(process.resourcesPath, 'Orca Computer Use.app')
  const expected = join(bundle, 'Contents', 'MacOS', 'orca-computer-use-macos')
  const leaf = '1A64886FC7E5E1F662DC5067290692D01303F009'
  const requirement = `identifier "com.orca-custom.app.computer-use" and certificate leaf = H"${leaf}" and info[CFBundleExecutable] = "orca-computer-use-macos"`
  if (
    (executable !== undefined && executable !== expected) ||
    (await realpath(expected)) !== expected ||
    (await lstat(expected)).nlink !== 1
  ) {
    throw new RuntimeClientError('accessibility_error', 'Unexpected Orca Custom helper path')
  }
  const result = await runProcess({
    program: '/usr/bin/codesign',
    args: ['--verify', '--strict', '-R', `=${requirement}`, bundle],
    timeoutMs: 5000
  })
  if (result.code !== 0 || result.timedOut) {
    throw new RuntimeClientError(
      'accessibility_error',
      'Orca Custom helper signature verification failed'
    )
  }
  return expected
}

export function customLaunchArgs(args: string[]): string[] {
  return ['--launch-custom', customHelperPath(), ...args]
}

let customSetup: ReturnType<typeof spawnProcess> | null = null

export function startCustomSetup(launcher: string, args: string[]): Promise<void> {
  const child = spawnProcess({
    program: launcher,
    args: customLaunchArgs(args),
    stdio: ['ignore', 'pipe', 'ignore']
  })
  customSetup = child
  return new Promise((resolve, reject) => {
    const failed = (): void => {
      clearTimeout(timeout)
      if (customSetup === child) {
        customSetup = null
      }
      reject(
        new RuntimeClientError('accessibility_error', 'Could not launch Orca Custom Computer Use')
      )
    }
    const timeout = setTimeout(() => {
      reapMacOSProviderProcess(child)
      failed()
    }, 10_000)
    child.once('error', failed)
    child.once('close', failed)
    child.stdout?.once('data', (data: Buffer) => {
      if (data.length !== 1 || data[0] !== 1) {
        reapMacOSProviderProcess(child)
        failed()
        return
      }
      clearTimeout(timeout)
      resolve()
    })
  })
}

export async function closeCustomSetup(): Promise<void> {
  if (customSetup) {
    const child = customSetup
    await new Promise<void>((resolve) => {
      child.once('close', () => resolve())
      reapMacOSProviderProcess(child)
    })
  }
}
