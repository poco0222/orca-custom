import type { ProviderRelayChannel } from './provider-relay-channel'
import {
  DaemonConnectionLostError,
  DaemonRequestTimeoutError,
  PROVIDER_RELAY_SPAWN_UNPROVEN
} from '../daemon/protocol/daemon-errors'
import { KeptProviderRelayUnreachableError } from './provider-relay-kept-rebind'
import { beginProviderRelaySpawn, retainProviderRelay } from './provider-relay-ownership'
import type { ProviderRelayPlacementLogFields } from './provider-relay-placed-records'

type Spawned = Awaited<ReturnType<ProviderRelayChannel['spawn']>>

/** Past the daemon's own end for a never-attached agent (60 s), with room for its close. */
const UNANSWERED_SPAWN_ENDED_MS = 2 * 60_000

/** Chats whose spawn went unanswered and may still have an agent no app took: until when, and
 *  whether a listing after the loss answered (until one does, each retry asks again). */
type UnansweredSpawn = {
  until: number
  listed: boolean
  socketPath: string
  owner: ProviderRelayPlacementLogFields
}
const unresolved = new Map<string, UnansweredSpawn>()
/** Orphans whose close is under way. */
const closing = new Set<string>()

/**
 * An unanswered spawn may still start the agent: the daemon can still be preparing it, or another
 * app may hold it. So nothing starts for the chat until the daemon's own end for an agent no app
 * took has passed, whatever its list shows now. An agent it lists for the chat that no app took is
 * ended meanwhile, never taken (it may run on settings this launch no longer has).
 * Why its own request: a shared listing can be one taken before the spawn.
 */
async function settle(
  channel: ProviderRelayChannel | null,
  chatKey: string,
  entry: UnansweredSpawn,
  recordSpawn?: (relayId: string, pid: number) => Promise<void>
): Promise<never> {
  const { daemonInstance: instance, daemonPid } = entry.owner
  const stillOwner = () => {
    const daemon = channel?.client.getDaemonIdentity()
    return (
      Boolean(entry.socketPath) &&
      instance &&
      daemon?.launchNonce === instance &&
      daemon.pid === daemonPid &&
      channel?.client.socketPath === entry.socketPath &&
      (recordSpawn !== undefined || unresolved.get(chatKey) === entry)
    )
  }
  if (!channel || !stillOwner()) {
    throw new KeptProviderRelayUnreachableError(chatKey, 'unreachable', entry.owner)
  }
  const listed = await channel.listChats([chatKey]).catch(() => null)
  if (!listed || !listed.daemonInstance || listed.daemonInstance !== instance || !stillOwner()) {
    throw new KeptProviderRelayUnreachableError(chatKey, 'unreachable', entry.owner)
  }
  entry.listed = true
  const orphan = listed.relays.find(
    (info) =>
      info.chatKey === chatKey &&
      !info.attached &&
      (info.exit === null || info.treeCloseUnproven === true)
  )
  if (orphan) {
    entry.owner = { ...entry.owner, relayId: orphan.relayId }
    const key = JSON.stringify([entry.socketPath, instance, orphan.relayId])
    if (!closing.has(key)) {
      closing.add(key)
      if (recordSpawn && orphan.pid !== null) {
        await recordSpawn(orphan.relayId, orphan.pid).catch(() => undefined)
      }
      if (stillOwner()) {
        void channel
          .close(orphan.relayId)
          .catch(() => {})
          .finally(() => closing.delete(key))
      } else {
        closing.delete(key)
      }
    }
  }
  throw new KeptProviderRelayUnreachableError(chatKey, 'unreachable', entry.owner)
}

function pruneExpired(now: number): void {
  // Entries are in deadline order, so only the expired ones at the front are reclaimed.
  for (const [chat, { until }] of unresolved) {
    if (now < until) {
      break
    }
    unresolved.delete(chat)
  }
}

/** Before anything starts for a chat whose spawn went unanswered: refused until its window ends. */
export async function settleUnansweredSpawn(
  channel: () => Promise<ProviderRelayChannel | null>,
  chatKey: string
): Promise<void> {
  const entry = unresolved.get(chatKey)
  if (!entry) {
    return
  }
  if (Date.now() >= entry.until) {
    unresolved.delete(chatKey)
    return
  }
  // Once a listing answered, the window alone decides; until then a retry looks for a leftover.
  if (!entry.listed) {
    await settle(await channel(), chatKey, entry)
  }
  throw new KeptProviderRelayUnreachableError(chatKey, 'unreachable', entry.owner)
}

/** A lost reply or explicit unproven exit means the daemon may still own this agent. */
function spawnMayHaveStarted(error: unknown): boolean {
  return (
    error instanceof DaemonRequestTimeoutError ||
    (error instanceof Error && error.message === PROVIDER_RELAY_SPAWN_UNPROVEN) ||
    // `request` throws this before sending anything when there is no socket.
    (error instanceof DaemonConnectionLostError && error.message !== 'Not connected')
  )
}

/** A spawn whose reply is lost refuses the chat's starts until its window ends; see `settle`. */
export async function spawnSettlingUnanswered(
  channel: ProviderRelayChannel,
  chatKey: string,
  spawn: () => Promise<Spawned>,
  recordSpawn?: (relayId: string, pid: number) => Promise<void>,
  preparedOn?: string
): Promise<Spawned> {
  const socketPath = channel.client.socketPath
  const daemon = channel.client.getDaemonIdentity()
  const instance = daemon?.launchNonce ?? null
  const spawnedOwner: ProviderRelayPlacementLogFields = daemon
    ? { daemonInstance: daemon.launchNonce, daemonPid: daemon.pid }
    : {}
  if (preparedOn && instance !== preparedOn) {
    return { refused: 'unavailable' }
  }
  const finish = beginProviderRelaySpawn(instance)
  try {
    const reply = await spawn()
    if ('relayId' in reply) {
      retainProviderRelay(reply.daemonInstance ?? instance, reply.relayId)
    }
    finish(false)
    return reply
  } catch (error) {
    const unanswered = spawnMayHaveStarted(error)
    finish(unanswered)
    // A daemon's own refusal, or a request never sent, started nothing: the chat starts as before.
    if (!unanswered) {
      return { refused: 'unavailable' }
    }
    const now = Date.now()
    const entry = {
      socketPath,
      until: now + UNANSWERED_SPAWN_ENDED_MS,
      listed: false,
      owner: spawnedOwner
    }
    if (!recordSpawn) {
      pruneExpired(now)
      // Moved to the back, keeping the map in deadline order.
      unresolved.delete(chatKey)
      unresolved.set(chatKey, entry)
    }
    // Never a direct start in its place: the daemon may still start this one.
    return await settle(channel, chatKey, entry, recordSpawn)
  }
}
