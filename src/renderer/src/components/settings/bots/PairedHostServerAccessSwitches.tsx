import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { PairedServerListItem } from '../../../../../shared/rpc-contract/paired-server-asks-params'
import { usePairedServerHosts } from '@/components/bots/use-paired-server-client-mentions'
import { useHostServerAgentAccess } from './use-paired-server-agent-access'
import { PairedServerAgentAccessSection } from './PairedServerAgentAccessSwitch'

const NO_SERVERS: readonly PairedServerListItem[] = []

/** "Messages from other computers" for a bot host this app is paired to (WSL, a headless server):
 *  the servers it is paired to in turn, each switch toggling always-allow on that host. */
export function PairedHostServerAccessSwitches({
  hostId
}: {
  hostId: ExecutionHostId
}): React.JSX.Element | null {
  const { servers, setAccess } = useHostServerAgentAccess(
    hostId,
    usePairedServerHosts(true).get(hostId)?.servers ?? NO_SERVERS
  )
  return (
    <PairedServerAgentAccessSection
      servers={servers}
      onChange={(server, allowed) => setAccess(server.environmentId, allowed)}
    />
  )
}
