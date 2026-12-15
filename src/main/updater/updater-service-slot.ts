import type * as UpdaterService from './updater-service'
import { CUSTOM_BUILD } from '../../shared/custom-build'
import type { UpdateStatus } from '../../shared/updater/update-status-types'
import { memoizeSuccessfulLoad } from '../../shared/concurrency/memoize-successful-load'

export type RegisteredUpdaterService = {
  getUpdateStatus: () => UpdateStatus
  isQuittingForUpdate: () => boolean
  isNativeUpdateInstallUnderWay: () => boolean
  applyTeamPolicyBeforeQuit: () => void
  applyAutomaticUpdatesSetting: () => void
  stop?: () => Promise<void>
  finishCustomQuit?: (success: boolean) => void
}

let registered: RegisteredUpdaterService | null = null

export function registerUpdaterService(service: RegisteredUpdaterService): void {
  registered = service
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
  return registered?.isQuittingForUpdate() ?? false
}

export function isNativeUpdateInstallUnderWay(): boolean {
  return registered?.isNativeUpdateInstallUnderWay() ?? false
}

export function applyTeamPolicyBeforeQuit(): void {
  registered?.applyTeamPolicyBeforeQuit()
}

export function applyAutomaticUpdatesSetting(): void {
  registered?.applyAutomaticUpdatesSetting()
}

export function finishCustomUpdateQuit(success: boolean): void {
  registered?.finishCustomQuit?.(success)
}
