import { CUSTOM_BUILD } from '../../../../shared/custom-build'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { PROTOCOL_VERSION } from '../../protocol/daemon-protocol-version'

/** Keep labels stable across upgrades, isolated by profile, protocol, and optional role suffix. */
export function macDaemonJobLabel(
  userDataPath: string,
  protocolVersion = PROTOCOL_VERSION,
  labelSuffix?: string
): string {
  const profileKey = createHash('sha256').update(resolve(userDataPath)).digest('hex').slice(0, 16)
  const suffix = labelSuffix ? `.${labelSuffix}` : ''
  const id = CUSTOM_BUILD ? 'com.orca-custom.app' : 'com.stablyai.orca'
  return `${id}.terminal.${profileKey}.v${protocolVersion}${suffix}`
}
