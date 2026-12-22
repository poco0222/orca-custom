import type {
  CustomDisplayVersion,
  InstallReadiness,
  LinuxPackageInstallInstructions,
  QuitAndInstallAdmission,
  ReleaseBuildListResult,
  UpdateCheckOptions,
  UpdateStatus
} from '../../../shared/updater/update-status-types'
import type { ReleaseChannel } from '../../../shared/updater/release-channel'

export type UpdaterApi = {
  getVersion: () => Promise<string>
  /** Orca Custom desktop only; `getVersion` stays the real compatibility version. */
  getCustomDisplayVersion?: () => Promise<CustomDisplayVersion | null>
  getStatus: () => Promise<UpdateStatus>
  check: (options?: UpdateCheckOptions) => Promise<void>
  download: () => Promise<void>
  cancelCustomUpdate?: () => Promise<void>
  quitAndInstall: (candidate?: {
    version: string
    digest: string
  }) => Promise<QuitAndInstallAdmission>
  /** Desktop-only. Read-only preview of a manual restart for `expectedVersion`. */
  getInstallReadiness: (expectedVersion?: string) => Promise<InstallReadiness>
  dismissNudge: () => Promise<void>
  dismissAvailableUpdate: () => Promise<void>
  snoozeRequiredUpdate: () => Promise<void>
  /** Desktop-only. Rejects unless the current status carries `linux-package-install` recovery. */
  getLinuxPackageInstallInstructions: () => Promise<LinuxPackageInstallInstructions>
  /** Desktop-only. Reveals the revalidated cached package in the native file manager. */
  showLinuxPackage: () => Promise<void>
  /** Use force to bypass the cache only for an explicit refresh. */
  listBuilds: (
    channel: ReleaseChannel,
    options?: { force?: boolean }
  ) => Promise<ReleaseBuildListResult>

  onStatus: (callback: (status: UpdateStatus) => void) => () => void
  onClearDismissal: (callback: () => void) => () => void
}
