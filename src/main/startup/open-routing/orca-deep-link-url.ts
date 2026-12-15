import { CUSTOM_BUILD } from '../../../shared/custom-build'
import { isPluginInstallLinkArgument } from '../../../shared/plugins/catalog/plugin-install-link'
import { parseSkillShareId } from '../../../shared/skills/sharing/skill-share-link'

/** macOS open-url: claim only links Orca routes, so other schemes keep their default handling. */
export function isRoutedOrcaDeepLink(url: string): boolean {
  return parseSkillShareId(url) !== null || isPluginInstallLinkArgument(url)
}

export function normalizeDesktopLink(url: string): string {
  if (!CUSTOM_BUILD) {
    return url
  }
  return url.startsWith('orca-custom://') ? url.replace('orca-custom://', 'orca://') : ''
}
