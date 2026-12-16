import type { DaemonClient } from '../daemon/transport/client/daemon-client'
import { getProviderRelayHostClient } from '../daemon/providers/lifecycle/daemon-provider-state'
import { PROTOCOL_VERSION } from '../daemon/protocol/daemon-protocol-version'
import { setTimeout as delay } from 'node:timers/promises'
import { customUpdatePool } from '../codex/app-server/shared-servers/codex-shared-server-pool'
import type { ProviderRelayListResult } from '../daemon/protocol/daemon-provider-relay-protocol'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { providerRelayRoute } from '../provider-relay/provider-relay-route'
import { updateTerminalBusy } from './lifecycle/automatic-install-blocking-work'
import type { UpdaterSetupOptions } from './lifecycle/updater-setup'

export async function releaseForCustomUpdate(
  options: UpdaterSetupOptions,
  current: () => boolean
): Promise<boolean> {
  const host = getStructuredAgentSessionHost()
  const dispatchBusy = () => {
    try {
      return options.customDispatchBusy?.() !== false
    } catch {
      return true
    }
  }
  const allowed = () =>
    current() &&
    host === getStructuredAgentSessionHost() &&
    !options.teamRestart?.hasWorkingAgents() &&
    !dispatchBusy() &&
    !updateTerminalBusy()
  if (!allowed()) {
    return false
  }
  const clients = new Set(await providerRelayRoute()?.all())
  const primary = getProviderRelayHostClient()
  if (primary) {
    clients.add(primary)
  }
  const relays = new Map<DaemonClient, string>()
  for (const client of clients) {
    const identity = client.getDaemonIdentity()
    if (client.protocolVersion !== PROTOCOL_VERSION || !identity?.launchNonce) {
      return false
    }
    const inventory = await client.request<{ sessions: unknown[] }>('listSessions', undefined, 2000)
    if (
      !Array.isArray(inventory.sessions) ||
      inventory.sessions.length ||
      identity.launchNonce !== client.getDaemonIdentity()?.launchNonce
    ) {
      return false
    }
    if (identity.providerRelay) {
      relays.set(client, identity.launchNonce)
    }
  }
  if (!allowed() || (host && !(await host.updateAgents.releaseForUpdate(allowed)))) {
    return false
  }
  const quiet = () => allowed() && !host?.updateAgents.hasUpdateAgents()
  const pool = customUpdatePool()
  if (!quiet() || (pool && !(await pool.retirement.releaseForUpdate(quiet)))) {
    return false
  }
  const deadline = Date.now() + 10000
  while (quiet() && Date.now() < deadline) {
    let empty = true
    for (const [client, instance] of relays) {
      if (!(await collectIdleCodex(client, instance, quiet))) {
        empty = false
      }
    }
    if (empty && !customUpdatePool()?.updateBusy()) {
      options.customRestartBusy = () =>
        host !== getStructuredAgentSessionHost() ||
        dispatchBusy() ||
        !!getStructuredAgentSessionHost()?.updateAgents.hasUpdateAgents() ||
        !!customUpdatePool()?.updateBusy()
      return quiet()
    }
    await delay(200)
  }
  return false
}

async function collectIdleCodex(client: DaemonClient, instance: string, current: () => boolean) {
  const listing = await client.request<ProviderRelayListResult>('relayList', {}, 2000)
  if (
    !current() ||
    listing.daemonInstance !== instance ||
    client.getDaemonIdentity()?.launchNonce !== instance ||
    !listing.closesFinishedRelays
  ) {
    return false
  }
  if (!listing.relays.length) {
    return true
  }
  for (const info of listing.relays) {
    const exit = info.exit
    if (
      info.agent !== 'codex-shared' ||
      !info.chatKey.startsWith('codex-pool:') ||
      info.attached !== false ||
      !exit?.idleStopped ||
      exit.capStopped ||
      exit.ownerLost ||
      exit.error ||
      !info.outputEnded ||
      info.treeCloseUnproven ||
      info.pendingCount !== 0 ||
      !Number.isSafeInteger(info.nextSeq)
    ) {
      continue
    }
    if (!current() || client.getDaemonIdentity()?.launchNonce !== instance) {
      return false
    }
    const answer = await client.request<{
      closed: boolean
      daemonInstance?: string
      relayId?: string
    }>(
      'relayClose',
      { relayId: info.relayId, finishedOn: instance, idleCodexEnd: info.nextSeq },
      2000
    )
    if (!answer.closed || answer.daemonInstance !== instance || answer.relayId !== info.relayId) {
      throw new Error('Shared agent exit could not be verified')
    }
  }
  return false
}
