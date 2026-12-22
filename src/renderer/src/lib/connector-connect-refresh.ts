// What a connect trip's link changes on the host: its linked accounts and its GitHub state.
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'
import { refreshBotGitHub } from './bot-github-state'
import { refreshConnectorLinks } from './connector-links-state'

export function refreshAfterConnectorConnect(hostId: ExecutionHostId): Promise<unknown> {
  return Promise.all([refreshBotGitHub(hostId), refreshConnectorLinks(hostId)])
}
