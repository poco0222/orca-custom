import { CUSTOM_BUILD } from '../../shared/custom-build'
const MACOS_PACKAGED_BUNDLE_ID = CUSTOM_BUILD ? 'com.orca-custom.app' : 'com.stablyai.orca'

// Dev launches run a rebranded Electron.app whose bundle ID the launcher exports.
export function getMacosNotificationBundleId(): string {
  return process.env.ORCA_DEV_MACOS_BUNDLE_ID ?? MACOS_PACKAGED_BUNDLE_ID
}
