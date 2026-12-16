import { withTimeoutResult } from '../../../../shared/concurrency/promise-timeout-fallback'
import { attached } from '../../../provider-relay/provider-relay-attached-agents'
import type { CodexSharedServer } from './codex-shared-server'
import type { CodexKeptServers } from './codex-shared-server-kept-servers'
import { providerRelayQuitting } from '../../../provider-relay/app-provider-relays'
const IDLE_SERVER_STOP_MS = 60_000
const UPDATE_ACK_WAIT_MS = 3_000
export class CodexServerRetirement {
  private readonly idleTimers = new Map<CodexSharedServer, ReturnType<typeof setTimeout>>()
  constructor(
    private readonly host: {
      available: () => boolean
      allServers: () => CodexSharedServer[]
      kept: CodexKeptServers
      track: (server: CodexSharedServer) => void
      remove: (server: CodexSharedServer) => void
      stop: (server: CodexSharedServer) => void
      exited: (server: CodexSharedServer) => void
    }
  ) {}
  /** Called when a chat leaves a server or the server exits. */
  onServerFreed(server: CodexSharedServer): void {
    if (server.exited) {
      this.host.remove(server)
      this.host.exited(server)
      return
    }
    server.keep.settleQuit()
    if (providerRelayQuitting() || server.leases.size > 0) {
      return
    }
    // A relayed one may run kept work of chats not open here: Codex says, after the idle wait.
    if (server.draining && !server.relay) {
      this.host.stop(server)
      return
    }
    if (!this.idleTimers.has(server)) {
      const timer = setTimeout(() => {
        this.idleTimers.delete(server)
        if (server.leases.size > 0 || providerRelayQuitting()) {
          return
        }
        if (server.relay) {
          void this.retireRelayed(server)
        } else {
          this.host.stop(server)
        }
      }, IDLE_SERVER_STOP_MS)
      timer.unref?.()
      this.idleTimers.set(server, timer)
    }
  }

  async releaseForUpdate(current: () => boolean): Promise<boolean> {
    for (const server of this.host.allServers()) {
      const eligible = () =>
        current() &&
        !providerRelayQuitting() &&
        this.host.available() &&
        !server.closed &&
        !server.leases.size &&
        !server.keep.toDaemon &&
        !server.draining
      // Direct servers have no daemon watching late work. Leave their ordinary idle timer intact.
      const timer = this.idleTimers.get(server)
      const key = server.relayed?.chatKey
      if (!server.relay || !eligible() || !timer || !key) {
        return false
      }
      // Drain consumed records before fencing. The fence must still protect every later line.
      const child = attached.get(key)
      if (
        !child ||
        child.relayId !== server.relay.relayId ||
        !(await withTimeoutResult(child.settle(true, UPDATE_ACK_WAIT_MS), UPDATE_ACK_WAIT_MS)).ok ||
        !eligible() ||
        timer !== this.idleTimers.get(server) ||
        attached.get(key) !== child ||
        !child.outputAcked
      ) {
        return false
      }
      this.cancelIdleStop(server)
      const open = await server.keep.fencedOpenWork().catch(() => null)
      if (!eligible() || !open || Object.values(open).some((keys) => keys.length)) {
        server.keep.unfence()
        this.onServerFreed(server)
        return false
      }
      this.host.remove(server)
      if (!(await this.host.kept.handBack(server, open, true))) {
        if (!server.exited) {
          this.host.track(server)
          this.onServerFreed(server)
        }
        return false
      }
      server.exitedWith(new Error('codex app-server handed back to its daemon'))
    }
    return current()
  }

  cancelIdleStop(server: CodexSharedServer): void {
    const timer = this.idleTimers.get(server)
    if (timer) {
      clearTimeout(timer)
      this.idleTimers.delete(server)
    }
  }

  /** Goes back to its daemon with the work Codex reports, which stops it a minute after nothing
   *  runs. Never stopped here: the read is a snapshot (a helper's start can reach Orca after its
   *  parent's idle reply), and only the daemon counts every line after it (acks are held). */
  private async retireRelayed(server: CodexSharedServer): Promise<void> {
    const open = await server.keep.fencedOpenWork()
    if (server.leases.size > 0 || providerRelayQuitting() || server.exited) {
      server.keep.unfence()
      return
    }
    this.handBack(server, open)
  }

  /** Its daemon idle-stops it once nothing runs; a later open of one of its chats reattaches it. */
  private handBack(server: CodexSharedServer, open: Record<string, string[][]> | null): void {
    this.host.remove(server)
    void this.host.kept.handBack(server, open).then((handed) => {
      if (handed) {
        server.exitedWith(new Error('codex app-server handed back to its daemon'))
      } else if (!server.exited) {
        this.host.stop(server)
      }
    })
  }
}
