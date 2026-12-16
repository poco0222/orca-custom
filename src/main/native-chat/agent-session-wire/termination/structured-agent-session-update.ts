import { activeProviderContext } from '../../../../shared/agent-session/conversation-context/agent-session-provider-context'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { StructuredAgentSessionHost } from '../host/structured-agent-session-host'
export function updateAgents(
  host: StructuredAgentSessionHost,
  get: StructuredAgentSessionHost['collaboratorsForTests']
) {
  function hasUpdateAgents(): boolean {
    return (
      get().runtimeState.startFlights.startingSessionIds().length > 0 ||
      [...get().sessions.values()].some((session) => !!session.child)
    )
  }

  async function releaseForUpdate(current: () => boolean): Promise<boolean> {
    const { runtimeState, sessions, deps, lifetime } = get()
    if (runtimeState.startFlights.startingSessionIds().length) {
      return false
    }
    const snapshot = Array.from(sessions, ([id, session]) => ({ id, child: session.child }))
    for (const { id, child } of snapshot) {
      if (!child) {
        continue
      }
      const eligible = () => {
        const record = deps.store.getConversation(id)
        const head = record && activeProviderContext(record).head
        const handle = head?.handle
        return (
          current() &&
          sessions.get(id)?.child === child &&
          !child.close &&
          !child.outcomeLost &&
          !host.reads.agentStarting(id) &&
          !deps.ephemeralSession?.(id) &&
          record?.location.executionHostId === LOCAL_EXECUTION_HOST_ID &&
          !record.location.wslDistro &&
          record.currentFence === child.fence &&
          record.ownerObservation.claimStatus === 'live' &&
          record.ownerObservation.handoffStage === null &&
          record.ownerObservation.provenHandleLinkId === head?.linkId &&
          !record.ownerObservation.unreconciled &&
          !!handle?.nativeId &&
          handle.agent === record.provider &&
          !record.conversationCommand
        )
      }
      if (!eligible()) {
        return false
      }
      await lifetime.idleSweep.release(id, true, undefined, eligible)
      const released = deps.store.getConversation(id)
      if (
        host.reads.agentRunning(id) ||
        released?.ownerObservation.claimStatus !== 'released' ||
        released.ownerObservation.deathEvidence?.ownerFence !== child.fence ||
        released.ownerObservation.deathEvidence.kind !== 'exit-observed' ||
        (released.lastRunPlacement?.kind === 'relayed' && released.lastRunPlacement.outcomeLost)
      ) {
        return false
      }
    }
    return current() && !hasUpdateAgents()
  }

  return { hasUpdateAgents, releaseForUpdate }
}
