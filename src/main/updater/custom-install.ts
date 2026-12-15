import type { InstallReadiness, UpdateStatus } from '../../shared/updater/update-status-types'
import { app } from 'electron'
import { runProcess, spawnProcess } from '@orca/process-host'
import {
  unlinkSync,
  copyFileSync,
  constants,
  readFileSync,
  writeFileSync,
  existsSync,
  lstatSync,
  realpathSync
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { mainWindow } from '../window/app-window-registry'
import { hasAutomaticInstallBlockingWork } from './lifecycle/automatic-install-blocking-work'
import type { UpdaterSetupOptions } from './lifecycle/updater-setup'

export const updatesRoot = () =>
  join(app.getPath('home'), 'DevTools/apps/orca-custom/updates.noindex')
let attempt: string | undefined
let quitting = false

export function isCustomUpdateQuit(): boolean {
  return quitting
}

function receipt(id: string, name: string): void {
  writeFileSync(join(updatesRoot(), `${id}.${name}`), String(process.pid), {
    flag: 'wx',
    mode: 0o600
  })
}

export function finishCustomQuit(success: boolean): void {
  if (!attempt) {
    return
  }
  const id = attempt
  attempt = undefined
  if (!success) {
    quitting = false
  }
  if (success || existsSync(join(updatesRoot(), `${id}.py`))) {
    receipt(id, success ? 'closed' : 'cancel')
  }
}

function busy(options: UpdaterSetupOptions): boolean {
  return !!options.teamRestart?.hasWorkingAgents() || hasAutomaticInstallBlockingWork()
}

export async function armInstall(
  options: UpdaterSetupOptions,
  version: string,
  digest: string
): Promise<void> {
  const root = updatesRoot()
  const info = lstatSync(root)
  if (
    realpathSync(root) !== root ||
    !info.isDirectory() ||
    info.uid !== process.getuid?.() ||
    info.mode & 0o077
  ) {
    throw new Error('Unsafe update directory')
  }
  const id = randomUUID()
  const script = join(root, `${id}.py`)
  copyFileSync(
    join(process.resourcesPath, 'orca-custom/install.py'),
    script,
    constants.COPYFILE_EXCL
  )
  const child = spawnProcess({
    program: '/usr/bin/python3',
    args: ['-IB', script, 'install', String(process.pid), version, digest],
    env: { HOME: app.getPath('home'), PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' },
    cwd: root,
    detached: true,
    stdio: 'ignore'
  })
  let failed = false
  child.once('error', () => {
    failed = true
  })
  child.unref()
  attempt = id
  const deadline = Date.now() + 90000
  while (!existsSync(join(root, `${id}.ready`))) {
    if (failed || child.exitCode !== null || child.signalCode || Date.now() > deadline) {
      const failure = join(root, `${id}.error`)
      if (existsSync(failure)) {
        const message = JSON.parse(readFileSync(failure, 'utf8'))
        unlinkSync(failure)
        throw new Error(message)
      }
      throw new Error('Installer unavailable. Check space and try again.')
    }
    await delay(150)
  }
  if (busy(options)) {
    throw new Error('busy')
  }
  await options.onBeforeQuit?.()
  if (attempt !== id || child.exitCode !== null || child.signalCode || busy(options)) {
    throw new Error('busy')
  }
  quitting = true
  app.quit()
  await new Promise<void>((resolve, reject) => {
    child.once('exit', () => {
      if (attempt === id) {
        reject(new Error('Restart cancelled or timed out. Please retry.'))
      } else {
        resolve()
      }
    })
  })
}

function installer(args: string[], timeoutMs: number | null) {
  return runProcess({
    program: '/usr/bin/python3',
    args: ['-IB', join(process.resourcesPath, 'orca-custom/install.py'), ...args],
    env: { HOME: app.getPath('home'), PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' },
    cwd: updatesRoot(),
    timeoutMs
  })
}

export async function probeInstall(): Promise<boolean> {
  try {
    return (await installer(['probe', String(process.pid)], 15000)).code === 0
  } catch {
    return false
  }
}

let confirmation: Promise<void> | undefined

export function confirmTrial(): Promise<void> {
  confirmation ??= confirmOnce().catch((error: unknown) => {
    confirmation = undefined
    throw error
  })
  return confirmation
}

async function windowReady(): Promise<boolean> {
  const window = mainWindow()
  if (!window || window.isDestroyed()) {
    return false
  }
  const ready: unknown = await Promise.race([
    window.webContents
      .executeJavaScript(
        "document.readyState === 'complete' && !!document.getElementById('root')?.childElementCount"
      )
      .catch(() => false),
    delay(1500, false, { ref: false })
  ])
  return ready === true && !window.isDestroyed() && window === mainWindow()
}

async function confirmOnce(): Promise<void> {
  const id =
    'orcaCustomTrial' in process && typeof process.orcaCustomTrial === 'string'
      ? process.orcaCustomTrial
      : undefined
  if (!id) {
    const failure = join(updatesRoot(), 'failure.json')
    if (existsSync(failure)) {
      const message = JSON.parse(readFileSync(failure, 'utf8'))
      unlinkSync(failure)
      throw new Error(message)
    }
    return
  }
  const [
    { PROFILE_STATE_DATABASE_SCHEMA_VERSION },
    { JOURNAL_DOMAIN_SCHEMA_VERSION },
    { SCHEMA_VERSION }
  ] = await Promise.all([
    import('../persistence/profile-state/database/profile-state-database-schema'),
    import('../native-chat/agent-session-journal/database/journal-domain-schema-version'),
    import('../runtime/orchestration/db/contract-constants')
  ])
  const schemas = JSON.stringify([
    PROFILE_STATE_DATABASE_SCHEMA_VERSION,
    JOURNAL_DOMAIN_SCHEMA_VERSION,
    SCHEMA_VERSION
  ])
  const deadline = Date.now() + 60000
  let attempts = 0
  while (Date.now() < deadline && attempts < 3) {
    if (!(await windowReady())) {
      await delay(250)
      continue
    }
    const file = join(updatesRoot(), `${id}.healthy`)
    if (!existsSync(file)) {
      receipt(id, 'healthy')
    } else if (!lstatSync(file).isFile() || readFileSync(file, 'utf8') !== String(process.pid)) {
      break
    }
    const result = await installer(['commit', String(process.pid), id, schemas], null).catch(
      () => null
    )
    if (result?.code === 0) {
      return
    }
    attempts++
    await delay(1000 * attempts)
  }
  throw new Error('confirmation')
}

export function installReadiness(
  settings: UpdaterSetupOptions | undefined,
  current: UpdateStatus['custom'],
  version: string | undefined,
  pending: boolean
): InstallReadiness {
  if (!settings || !app.isPackaged || process.platform !== 'darwin' || process.arch !== 'arm64') {
    return { ok: false, reason: 'unsupported-install' }
  }
  if (pending || busy(settings)) {
    return { ok: false, reason: 'busy' }
  }
  if (
    !current?.digest ||
    !current.version ||
    (current.phase !== 'ready' && current.phase !== 'error') ||
    current.version !== version
  ) {
    return { ok: false, reason: 'version-mismatch' }
  }
  return { ok: true }
}

export function isTarget(candidate: unknown): candidate is { version: string; digest: string } {
  return (
    !!candidate &&
    typeof candidate === 'object' &&
    'version' in candidate &&
    'digest' in candidate &&
    typeof candidate.version === 'string' &&
    typeof candidate.digest === 'string' &&
    /^[a-f0-9]{64}$/.test(candidate.digest)
  )
}
