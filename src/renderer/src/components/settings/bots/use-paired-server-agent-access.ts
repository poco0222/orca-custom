import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { botHostTarget } from '@/lib/bot-hosts'
import { onBotsChanged } from '@/lib/bots-changed-window-event'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  requestPairedServerHost,
  showPairedServerAccess,
  useReadPairedServers
} from '@/components/bots/use-paired-server-client-mentions'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { PairedServerListItem } from '../../../../../shared/rpc-contract/paired-server-asks-params'
import {
  pendingHostSwitchAccess,
  readPendingHostSwitches,
  subscribeHostSwitchWrites,
  writeHostSwitch
} from './paired-host-switch-writes'

type PairedServerAgentAccess = {
  servers: readonly PairedServerListItem[]
  setAccess: (environmentId: string, allowed: boolean) => void
}

/** Each of `read`'s servers with its switch: a choice still on its way (made in any window view),
 *  else what `hostId` last kept, so a failed write never shows as saved. Read again when
 *  `pairedKey` changes and when a server's prompt is answered anywhere. */
export function useHostServerAgentAccess(
  hostId: ExecutionHostId,
  read: readonly PairedServerListItem[],
  pairedKey = ''
): PairedServerAgentAccess {
  const pending = useSyncExternalStore(
    subscribeHostSwitchWrites,
    readPendingHostSwitches,
    readPendingHostSwitches
  )
  useEffect(() => {
    requestPairedServerHost(hostId, true)
    return onBotsChanged(() => requestPairedServerHost(hostId, true), hostId, { kinds: ['chats'] })
  }, [hostId, pairedKey])
  const servers = useMemo(
    () =>
      read.map((server) => {
        const access = pendingHostSwitchAccess(hostId, server.environmentId, pending)
        return access === undefined ? server : { ...server, access }
      }),
    [hostId, read, pending]
  )
  const setAccess = useCallback(
    (environmentId: string, allowed: boolean) => {
      void writeHostSwitch(hostId, environmentId, allowed, {
        write: async () => {
          await callRuntimeRpc(botHostTarget(hostId), 'pairedServerAsks.setServerAccess', {
            environmentId,
            allowed
          })
        },
        saved: (access) => showPairedServerAccess(hostId, environmentId, access),
        failed: (error) => toast.error(error instanceof Error ? error.message : String(error)),
        settled: () => requestPairedServerHost(hostId, true)
      })
    },
    [hostId]
  )
  return { servers, setAccess }
}

/** This computer's own switches: whether each server it is paired to may message agents here. */
export function usePairedServerAgentAccess(
  environmentIds: readonly string[]
): PairedServerAgentAccess {
  return useHostServerAgentAccess(
    LOCAL_EXECUTION_HOST_ID,
    useReadPairedServers(LOCAL_EXECUTION_HOST_ID),
    environmentIds.join('\n')
  )
}
