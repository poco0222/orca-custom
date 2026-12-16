import type { InstallReadiness, UpdateStatus } from '../../shared/updater/update-status-types'
import { app } from 'electron'
import { runProcess, spawnProcess } from '@orca/process-host'
import { constants } from 'node:fs'
import { copyFile, link, lstat, open, readFile, realpath, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { mainWindow } from '../window/app-window-registry'
import { hasAutomaticInstallBlockingWork } from './lifecycle/automatic-install-blocking-work'
import type { CustomQuitOutcome } from './updater-service-slot'
import type { UpdaterSetupOptions } from './lifecycle/updater-setup'

export const updatesRoot = () =>
  join(app.getPath('home'), 'DevTools/apps/orca-custom/updates.noindex')
let attempt: string | undefined
let quitting = false

export function isCustomUpdateQuit(): boolean {
  return quitting
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return false
    }
    throw error
  }
}

async function consumeFailure(path: string): Promise<void> {
  if (await exists(path)) {
    const message = JSON.parse(await readFile(path, 'utf8'))
    await unlink(path)
    throw new Error(message)
  }
}

async function receipt(id: string, name: string): Promise<void> {
  const path = join(updatesRoot(), `${id}.${name}`)
  // A failed flush must never leave a valid-looking authorization to switch.
  const temp = `${path}.${randomUUID()}`
  const handle = await open(temp, 'wx', 0o600)
  try {
    try {
      await handle.writeFile(String(process.pid))
      await handle.sync()
    } finally {
      await handle.close()
    }
    await link(temp, path)
  } finally {
    await unlink(temp)
  }
}

export async function finishCustomQuit(outcome: CustomQuitOutcome): Promise<void> {
  const id = attempt
  if (!id) {
    return
  }
  attempt = undefined
  if (outcome === 'cancel') {
    quitting = false
    if (!(await exists(join(updatesRoot(), `${id}.py`)))) {
      return
    }
  }
  await receipt(id, outcome)
}

function busy(options: UpdaterSetupOptions): boolean {
  return (
    !!options.teamRestart?.hasWorkingAgents() ||
    hasAutomaticInstallBlockingWork() ||
    !!options.customRestartBusy?.()
  )
}

export async function armInstall(
  options: UpdaterSetupOptions,
  version: string,
  digest: string,
  isCurrent: () => boolean
): Promise<void> {
  const root = updatesRoot()
  const info = await lstat(root)
  if (
    (await realpath(root)) !== root ||
    !info.isDirectory() ||
    info.uid !== process.getuid?.() ||
    info.mode & 0o077
  ) {
    throw new Error('Unsafe update directory')
  }
  const id = randomUUID()
  const script = join(root, `${id}.py`)
  if (!isCurrent() || busy(options)) {
    throw new Error('busy')
  }
  await copyFile(
    join(process.resourcesPath, 'orca-custom/install.py'),
    script,
    constants.COPYFILE_EXCL
  )
  if (!isCurrent() || busy(options)) {
    await unlink(script)
    throw new Error('busy')
  }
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
  const unavailable = () => failed || child.exitCode !== null || child.signalCode !== null
  const cancelled = () => attempt !== id || !isCurrent() || busy(options)
  while (!(await exists(join(root, `${id}.ready`)))) {
    if (cancelled()) {
      throw new Error('busy')
    }
    if (unavailable() || Date.now() > deadline) {
      await consumeFailure(join(root, `${id}.error`))
      throw new Error('Installer unavailable. Check space and try again.')
    }
    await delay(150)
  }
  if (cancelled() || unavailable()) {
    throw new Error('busy')
  }
  await options.onBeforeQuit?.()
  if (cancelled() || unavailable()) {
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

export function confirmTrial(options: UpdaterSetupOptions): Promise<void> {
  confirmation ??= confirmOnce(options).catch((error: unknown) => {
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

async function confirmOnce(options: UpdaterSetupOptions): Promise<void> {
  const id =
    'orcaCustomTrial' in process && typeof process.orcaCustomTrial === 'string'
      ? process.orcaCustomTrial
      : undefined
  if (!id) {
    await consumeFailure(join(updatesRoot(), 'failure.json'))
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
    // A painted window does not imply that renderer hydration has opened the orchestration DB.
    if (!options.prepareCustomTrial?.(SCHEMA_VERSION)) {
      throw new Error('Orchestration database not ready for trial')
    }
    const file = join(updatesRoot(), `${id}.healthy`)
    try {
      await receipt(id, 'healthy')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error
      }
      const info = await lstat(file)
      if (
        !info.isFile() ||
        info.nlink !== 1 ||
        (await readFile(file, 'utf8')) !== String(process.pid)
      ) {
        break
      }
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
  pending: boolean,
  beforeRelease = false
): InstallReadiness {
  if (!settings || !app.isPackaged || process.platform !== 'darwin' || process.arch !== 'arm64') {
    return { ok: false, reason: 'unsupported-install' }
  }
  if (pending || (!beforeRelease && busy(settings))) {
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
