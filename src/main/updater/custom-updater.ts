import { CUSTOM_BUILD } from '../../shared/custom-build'
import type * as UpdaterService from './updater-service'
import { app } from 'electron'
import {
  installReadiness,
  probeInstall,
  isTarget,
  confirmTrial,
  finishCustomQuit,
  isCustomUpdateQuit
} from './custom-install'
import { command, shutdown, stopCommands, startInstall } from './custom-command'
import type * as Updates from '../../shared/updater/update-status-types'
import { sendToAllFullWindows } from '../window/app-window-routing'
import { sendStatus, rememberReady } from './custom-update-notices'
import type { UpdaterSetupOptions } from './lifecycle/updater-setup'
import { registerUpdaterService } from './updater-service-slot'

type CustomStatus = NonNullable<Updates.UpdateStatus['custom']>
const interval = 6 * 60 * 60 * 1000
let status: Updates.UpdateStatus = { state: 'idle' }
let settings: UpdaterSetupOptions | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let cancellation = Promise.resolve()
let installing: CustomStatus | undefined
let job: { controller: AbortController; manual: boolean; preparing: boolean } | undefined
let resume = false
const mode = () => settings?.getAutomaticUpdateMode?.() ?? 'off'

function publish(custom?: CustomStatus, manual = false): void {
  if (shutdown.signal.aborted) {
    return
  }
  // Snapshot reads and transient progress must never replay a notification.
  status = { state: 'idle', custom }
  sendStatus(status, manual, mode() !== 'off')
}

function schedule(delay?: number): void {
  clearTimeout(timer)
  if (installing || !settings || mode() === 'off' || job || shutdown.signal.aborted) {
    return
  }
  const last = settings.getLastUpdateCheckAt?.() ?? 0
  timer = setTimeout(
    () => void check(false),
    delay ?? Math.max(1000, Math.min(interval, last + interval - Date.now()))
  )
  timer.unref()
}

function changeMode(): void {
  clearTimeout(timer)
  if (job && !job.manual && (mode() === 'off' || (job.preparing && mode() !== 'auto'))) {
    job.controller.abort()
  }
  resume =
    mode() === 'auto' &&
    (status.custom?.phase === 'available' || job?.controller.signal.aborted === true)
  if (!job) {
    if (resume) {
      void check(false)
    } else {
      schedule()
    }
  }
}

async function check(manual: boolean, prepareVersion?: string): Promise<void> {
  if (
    installing ||
    !settings ||
    !app.isPackaged ||
    shutdown.signal.aborted ||
    (!manual && mode() === 'off')
  ) {
    return
  }
  if (job) {
    if (manual && !job.controller.signal.aborted) {
      job.manual = true
      publish(status.custom, true)
    }
    return
  }
  clearTimeout(timer)
  resume = false
  const controller = new AbortController()
  const active = { controller, manual, preparing: !!prepareVersion }
  job = active
  const { signal } = controller
  let restore = status.custom
  try {
    let version = prepareVersion
    if (!version) {
      publish({ phase: 'checking' }, manual)
      await confirmTrial(settings)
      if (signal.aborted || shutdown.signal.aborted) {
        return
      }
      const result = await command(active.manual ? 'check' : 'background', '', signal)
      if (signal.aborted || shutdown.signal.aborted) {
        return
      }
      if (result.phase !== 'available' || (!active.manual && mode() !== 'auto')) {
        publish(result, active.manual)
        return
      }
      restore = result
      version = result.version
    }
    if (!version) {
      throw new Error('Missing release version')
    }
    active.preparing = true
    publish({ phase: 'building', version })
    const result = await command(active.manual ? 'prepare' : 'automatic', version, signal, publish)
    if (!signal.aborted) {
      publish(result, active.manual)
    }
  } catch (error) {
    if (signal.aborted || shutdown.signal.aborted) {
      return
    }
    const previous = await command('ready', '', signal).catch(() => undefined)
    if (!signal.aborted) {
      publish(
        {
          phase: 'error',
          version: previous?.phase === 'ready' ? previous.version : undefined,
          digest: previous?.digest,
          message: error instanceof Error ? error.message : String(error)
        },
        active.manual
      )
    }
  } finally {
    if (signal.aborted && !shutdown.signal.aborted) {
      await command('clean').catch(() => {})
    }
    job = undefined
    if (!shutdown.signal.aborted) {
      if (signal.aborted) {
        publish(restore ? { ...restore, quiet: true } : undefined)
      } else {
        settings.setLastUpdateCheckAt?.(Date.now())
      }
      if (resume) {
        void check(false)
      } else {
        schedule(interval)
      }
    }
  }
}

export function cancelCustomUpdate(): void {
  if (job?.preparing) {
    job.controller.abort()
  }
}

function readiness(version?: string): Updates.InstallReadiness {
  return installReadiness(
    settings,
    status.custom,
    version,
    !!installing || !!job || shutdown.signal.aborted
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
  schedule()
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
  const preview = await customReadiness(version)
  assertTrusted()
  if (!preview.ok) {
    return { accepted: false, reason: preview.reason === 'wsl-move-hold' ? 'busy' : preview.reason }
  }
  if (status.custom?.digest !== digest || !readiness(version).ok) {
    return { accepted: false, reason: 'busy' }
  }
  clearTimeout(timer)
  const offer = status.custom
  installing = offer
  publish({ phase: 'installing', version, digest })
  void startInstall(settings, version, digest, () => installing === offer).catch(
    (error: unknown) => {
      if (installing === offer) {
        abortInstall(error instanceof Error ? error.message : 'Could not start installer')
      }
    }
  )
  return { accepted: true }
}

const disabled = (): never => {
  throw new Error('Native installation disabled in Orca Custom')
}
const noop = (): void => {}
const unsupported = {
  installMode: 'unsupported-headless-serve',
  automatic: false,
  reason: 'updater-unavailable'
} as const

export const customUpdater: typeof UpdaterService = {
  setupAutoUpdater: (_, options) => {
    if (!options || !app.isPackaged || settings) {
      return
    }
    settings = options
    void confirmTrial(options)
      .then(async () => {
        await command('clean')
        return command('ready')
      })
      .then((ready) => {
        if (!job && !status.custom && ready.phase === 'ready') {
          rememberReady(ready)
          publish({ ...ready, quiet: true })
        }
      })
      .catch((error: unknown) => {
        if (!job && !status.custom) {
          publish(
            { phase: 'error', message: error instanceof Error ? error.message : 'Update pending' },
            true
          )
        }
      })
      .finally(() => schedule())
  },
  getUpdateStatus: () => status,
  applyAutomaticUpdatesSetting: changeMode,
  checkForUpdates: () => void check(false),
  checkForUpdatesFromMenu: () => void check(true),
  downloadUpdate: () => {
    if (status.custom?.phase === 'available') {
      void check(true, status.custom.version)
    }
  },
  getInstallReadiness: readiness,
  quitAndInstall: () => ({ accepted: false, reason: 'unsupported-install' }),
  isQuittingForUpdate: isCustomUpdateQuit,
  isNativeUpdateInstallUnderWay: () => false,
  applyTeamPolicyBeforeQuit: noop,
  resolveUpdateInstallMode: () => unsupported.installMode,
  getRemoteServerUpdateSupport: () => unsupported,
  getRemoteServerUpdaterSnapshot: (runtimeId) => ({
    runtimeId,
    appVersion: app.getVersion(),
    support: unsupported,
    status: { state: 'idle' }
  }),
  checkForRemoteServerUpdate: disabled,
  downloadRemoteServerUpdate: disabled,
  installRemoteServerUpdate: disabled,
  snoozeRequiredUpdate: disabled,
  getLinuxPackageInstallInstructions: disabled,
  showLinuxPackage: disabled,
  listAvailableReleaseBuilds: async () => [],
  dismissNudge: noop,
  dismissAvailableUpdate: noop
}
if (CUSTOM_BUILD) {
  registerUpdaterService({
    ...customUpdater,
    stop: async () => {
      if (!isCustomUpdateQuit()) {
        abortInstall('Update cancelled.')
      }
      clearTimeout(timer)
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
