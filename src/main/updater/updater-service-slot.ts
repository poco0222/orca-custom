import type * as UpdaterService from './updater-service'
import { CUSTOM_BUILD } from '../../shared/custom-build'
import type { UpdateStatus } from '../../shared/updater/update-status-types'
import { memoizeSuccessfulLoad } from '../../shared/concurrency/memoize-successful-load'

export type CustomQuitOutcome = 'cancel' | 'closed' | 'failed'

export type RegisteredUpdaterService = {
  getUpdateStatus: () => UpdateStatus
  isQuittingForUpdate: () => boolean
  isNativeUpdateInstallUnderWay: () => boolean
  applyTeamPolicyBeforeQuit: () => void
  applyAutomaticUpdatesSetting: () => void
  stop?: () => Promise<void>
  finishCustomQuit?: (outcome: CustomQuitOutcome) => Promise<void>
}

let registered: RegisteredUpdaterService | null = null
let startupUpdateInstallInProgress = false

export function registerUpdaterService(service: RegisteredUpdaterService): void {
  registered = service
}

export function setStartupUpdateInstallInProgress(active: boolean): void {
  startupUpdateInstallInProgress = active
}

export const loadUpdaterService = memoizeSuccessfulLoad(async (): Promise<typeof UpdaterService> =>
  CUSTOM_BUILD ? (await import('./custom-updater')).customUpdater : import('./updater-service')
)

export function stopLoadedUpdater(): Promise<void> {
  return registered?.stop?.() ?? Promise.resolve()
}

export function getLoadedUpdateStatus(): UpdateStatus {
  return registered ? registered.getUpdateStatus() : { state: 'idle' }
}

export function isQuittingForUpdate(): boolean {
  return startupUpdateInstallInProgress || (registered?.isQuittingForUpdate() ?? false)
}

export function isNativeUpdateInstallUnderWay(): boolean {
  return startupUpdateInstallInProgress || (registered?.isNativeUpdateInstallUnderWay() ?? false)
}

export function applyTeamPolicyBeforeQuit(): void {
  registered?.applyTeamPolicyBeforeQuit()
}

export function applyAutomaticUpdatesSetting(): void {
  registered?.applyAutomaticUpdatesSetting()
}

export function finishCustomUpdateQuit(outcome: CustomQuitOutcome): Promise<void> {
  return registered?.finishCustomQuit?.(outcome) ?? Promise.resolve()
}
