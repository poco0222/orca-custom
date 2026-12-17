import { app } from 'electron'
import type * as UpdaterService from './updater-service'
const disabled = (): never => {
  throw new Error('Native installation disabled in Orca Custom')
}
const noop = (): void => {}
const unsupported = {
  installMode: 'unsupported-headless-serve',
  automatic: false,
  reason: 'updater-unavailable'
} as const

export const disabledUpdates = {
  isNativeUpdateInstallUnderWay: () => false,
  applyTeamPolicyBeforeQuit: noop,
  applyAutomaticUpdatesSetting: noop,
  checkForUpdates: noop,
  downloadUpdate: noop,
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
} satisfies Partial<typeof UpdaterService>
