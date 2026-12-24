import { app, powerMonitor } from 'electron'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import type { OrcaRuntimeRpcServer } from '../../runtime/rpc/server/runtime-rpc'
import { installRelayHost } from '../../runtime/mobile-cloud-relay/relay-host-install'
import { mainProcessState as state } from '../main-process-state'
import { isMainProcessCloudFenced } from './cloud-lifecycle'

// Keep the relay available for shared Bots and revocation after proxy setup.
export function startMainProcessRelayService(runtimeRpc: OrcaRuntimeRpcServer): void {
  if (isMainProcessCloudFenced()) {
    return
  }
  state.core.relayHost = installRelayHost({
    runtimeRpc,
    userDataPath: getProfileUserDataPath(),
    appVersion: app.getVersion(),
    whenNetworkReady: state.initialProxyApplicationReady,
    isFenced: isMainProcessCloudFenced,
    onStatus: () => {}
  })
  powerMonitor.on('resume', () => state.core.relayHost?.ensureLive())
}
