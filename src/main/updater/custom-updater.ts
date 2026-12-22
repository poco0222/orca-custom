import { disabledUpdates } from './custom-disabled-updates'
import { CUSTOM_BUILD } from '../../shared/custom-build'
import type * as UpdaterService from './updater-service'
import { app } from 'electron'
import {
  installReadiness,
  probeInstall,
  isTarget,
  confirmTrial,
  finishCustomQuit,
  isCustomUpdateQuit,
  updatesRoot
} from './custom-install'
import { candidateDisplayVersion } from './custom-display-version'
import { command, shutdown, stopCommands, startInstall, prepareRestart } from './custom-command'
import type * as Updates from '../../shared/updater/update-status-types'
import { sendToAllFullWindows } from '../window/app-window-routing'
import { sendStatus } from './custom-update-notices'
import type { UpdaterSetupOptions } from './lifecycle/updater-setup'
import { registerUpdaterService } from './updater-service-slot'

type CustomStatus = NonNullable<Updates.UpdateStatus['custom']>
let status: Updates.UpdateStatus = { state: 'idle' }
let settings: UpdaterSetupOptions | undefined
let cancellation = Promise.resolve()
let releasing: AbortController | undefined
let installing: CustomStatus | undefined
let job: { manual: boolean } | undefined

function publish(custom: CustomStatus, manual = false): void {
  if (shutdown.signal.aborted) {
    return
  }
  status = { state: 'idle', custom }
  sendStatus(status, manual)
}

async function checkLocalPackage(manual: boolean): Promise<void> {
  if (releasing || installing || !settings || !app.isPackaged || shutdown.signal.aborted) {
    return
  }
  if (job) {
    job.manual ||= manual
    return
  }
  job = { manual }
  try {
    if (manual) {
      publish({ phase: 'checking' }, true)
    }
    await confirmTrial(settings)
    if (!manual) {
      await command('clean')
    }
    const ready = await command('ready')
    const displayVersion = await candidateDisplayVersion(updatesRoot(), ready.version)
    const result = displayVersion ? { ...ready, displayVersion } : ready
    if (job.manual) {
      publish(result, true)
    } else if (result.phase === 'ready') {
      publish({ ...result, quiet: true })
    }
  } catch (error) {
    publish(
      { phase: 'error', message: error instanceof Error ? error.message : 'Local update failed' },
      true
    )
  } finally {
    job = undefined
  }
}

export function cancelCustomUpdate(): void {
  releasing?.abort()
}

function readiness(version?: string): Updates.InstallReadiness {
  return installReadiness(
    settings,
    status.custom,
    version,
    !!releasing || !!installing || !!job || shutdown.signal.aborted
  )
}

function abortInstall(message: string): void {
  if (!installing) {
    return
  }
  const previous = installing
  installing = undefined
  cancellation = finishCustomQuit('cancel').catch((error: unknown) => {
    console.error('[updater] Could not record cancellation', error)
  })
  sendToAllFullWindows('updater:quitAndInstallAborted')
  publish({ ...previous, phase: 'error', message, quiet: false }, true)
}

export async function customReadiness(version?: string): Promise<Updates.InstallReadiness> {
  await cancellation
  const preview = readiness(version)
  if (!preview.ok) {
    return preview
  }
  return (await probeInstall()) ? readiness(version) : { ok: false, reason: 'busy' }
}

export async function installCustomUpdate(
  candidate: unknown,
  assertTrusted: () => void
): Promise<Updates.QuitAndInstallAdmission> {
  if (!isTarget(candidate) || !settings || status.custom?.digest !== candidate.digest) {
    return { accepted: false, reason: 'version-mismatch' }
  }
  const { version, digest } = candidate
  await cancellation
  assertTrusted()
  const options = { ...settings }
  const offer = status.custom
  const current = () => !job && !installing && !shutdown.signal.aborted && status.custom === offer
  const preview = installReadiness(options, offer, version, !!releasing || !current(), true)
  if (!preview.ok) {
    return { accepted: false, reason: preview.reason === 'wsl-move-hold' ? 'busy' : preview.reason }
  }
  if (offer?.digest !== digest) {
    return { accepted: false, reason: 'version-mismatch' }
  }
  releasing = new AbortController()
  try {
    if (!(await prepareRestart(options, candidate, current, assertTrusted, releasing.signal))) {
      return { accepted: false, reason: 'busy' }
    }
  } catch {
    return { accepted: false, reason: 'busy' }
  } finally {
    releasing = undefined
  }
  if (!current() || !installReadiness(options, offer, version, false).ok) {
    return { accepted: false, reason: 'busy' }
  }
  installing = offer
  publish({ phase: 'installing', version, digest, displayVersion: offer.displayVersion })
  void startInstall(options, version, digest, () => installing === offer).catch(
    (error: unknown) => {
      if (installing === offer) {
        abortInstall(error instanceof Error ? error.message : 'Could not start installer')
      }
    }
  )
  return { accepted: true }
}

export const customUpdater: typeof UpdaterService = {
  setupAutoUpdater: (_, options) => {
    if (!options || !app.isPackaged || settings) {
      return
    }
    settings = options
    void checkLocalPackage(false)
  },
  getUpdateStatus: () => status,
  checkForUpdatesFromMenu: () => void checkLocalPackage(true),
  getInstallReadiness: readiness,
  quitAndInstall: () => ({ accepted: false, reason: 'unsupported-install' }),
  isQuittingForUpdate: isCustomUpdateQuit,
  ...disabledUpdates
}
if (CUSTOM_BUILD) {
  registerUpdaterService({
    ...customUpdater,
    stop: async () => {
      if (!isCustomUpdateQuit()) {
        abortInstall('Update cancelled.')
      }
      await Promise.all([stopCommands(), cancellation])
    },
    finishCustomQuit: (outcome) => {
      if (outcome !== 'cancel' && isCustomUpdateQuit()) {
        return finishCustomQuit(outcome)
      }
      abortInstall('Update cancelled. You can retry when ready.')
      return cancellation
    }
  })
}
