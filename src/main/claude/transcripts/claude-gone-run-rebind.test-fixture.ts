import { expect, vi } from 'vitest'
import { refuseUnclassified } from '../../../shared/agent-session/failures/agent-session-wire-refusals'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import {
  agentSessionOperationKey,
  pendingAgentSessionOperationRow
} from '../../../shared/agent-session/lifecycle/operations/agent-session-operation-ledger'
import { agentSessionConversationView } from '../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { applyAgentSessionRestartAdjudication } from '../../runtime/agent-session/ownership/agent-session-restart-lease-transitions'
import {
  commitAgentSessionProcessIdentity,
  releaseUnprovenAgentSessionOwner,
  reserveAgentSessionOwner
} from '../../runtime/agent-session/ownership/agent-session-lease-transitions'
import { join } from 'node:path'
import {
  launchedAgentSessionAccount,
  applyAgentSessionOwnerProof
} from '../../runtime/agent-session/ownership/agent-session-owner-proof'
import { settleFailedAgentSessionAcquisition } from '../../runtime/agent-session/ownership/agent-session-acquisition-failure-settlement'
import { failedAcquisitionSettlement } from '../../native-chat/agent-session-wire/acquisition/structured-agent-session-failed-create-refusal'
import {
  identity,
  relayed
} from '../../native-chat/agent-session-wire/host/testing/provider-relay-kept-run.test-fixture'
import { StructuredAgentSessionKeptOpens } from '../../native-chat/agent-session-wire/delivery/structured-agent-session-kept-open-reconciler'
import { rebindKeptStructuredAgentSessionAgent } from '../../native-chat/agent-session-wire/startup/structured-agent-session-kept-agent'
import * as starts from '../../native-chat/agent-session-wire/startup/structured-agent-session-agent-start'
import {
  settleGoneStructuredAgentSessionGeneration,
  type StructuredAgentSessionConversationOpenDeps
} from '../../native-chat/agent-session-wire/host/structured-agent-session-conversation-open'
import type { StructuredAgentSessionHostSession } from '../../native-chat/agent-session-wire/host/structured-agent-session-host-types'
import * as relays from '../../provider-relay/app-provider-relays'
import { providerRelayRunGate } from '../../provider-relay/provider-relay-run-liveness'
import { KeptProviderRelayEndedError } from '../../provider-relay/provider-relay-kept-rebind'

const now = 1800000060000
const operationId = '1800000060000-0123456789abcdef0123456789abcdef'
const callerKey = 'caller'
const child = identity(process.pid)
const { relayId, daemon } = relayed(1, process.pid)
const placement = { kind: 'relayed', relayId, daemon } as const
const reservation = {
  spawnToken: child.spawnToken,
  claimKeyId: 'key',
  handoffOperationId: operationId,
  leaseTtlMs: 5000,
  now
}
function reserve(record: AgentSessionRecord) {
  return reserveAgentSessionOwner({
    record,
    expectedFence: record.lease.runtimeFence,
    probe: { outcome: 'reservation-unused' },
    reservation
  }).record
}
function commit(record: AgentSessionRecord, id: string) {
  return commitAgentSessionProcessIdentity({
    record,
    sessionId: record.sessionId,
    fence: record.lease.runtimeFence,
    process: child,
    placement: { ...placement, relayId: id },
    now
  })
}
export function restartRelay(base: AgentSessionRecord, home: string) {
  const record = commit(
    reserve({ ...base, lease: { ...base.lease, runtimeFence: 0, deathEvidence: null } }),
    relayId
  )
  const live = applyAgentSessionOwnerProof(
    record,
    {
      sessionId: record.sessionId,
      fence: 1,
      now,
      launchedAccountHome: { variable: 'CLAUDE_CONFIG_DIR', path: home }
    },
    5000
  )
  const recovering = applyAgentSessionRestartAdjudication({
    record: live,
    probe: { outcome: 'indeterminate', reason: 'daemon listing pending' },
    now
  })
  const released = releaseUnprovenAgentSessionOwner({ record: recovering, expectedFence: 1, now })
  expect(released.lease).toMatchObject({
    runtimeFence: 2,
    claimStatus: 'released',
    deathEvidence: null
  })
  return released
}
function failRebind(record: AgentSessionRecord) {
  const { sessionId } = record
  const row = pendingAgentSessionOperationRow({
    callerKey,
    operationId,
    now,
    fingerprint: 'attach'
  })
  const error = new KeptProviderRelayEndedError(sessionId)
  const settled = settleFailedAgentSessionAcquisition(
    {
      records: new Map([[sessionId, record]]),
      operations: new Map([[agentSessionOperationKey(callerKey, operationId), row]]),
      unreadableRecords: new Map(),
      retiredClaimKeys: [],
      sessionTabs: null
    },
    {
      sessionId,
      fence: 3,
      spawnToken: child.spawnToken,
      callerKey,
      operationId,
      now,
      ...failedAcquisitionSettlement(error, { record, newSession: false })
    }
  )
  expect(settled.lease).toMatchObject({
    runtimeFence: 4,
    claimStatus: 'released',
    deathEvidence: { ownerFence: 3 }
  })
  return settled
}
export type RecoveryPath = 'failed rebind' | 'released retry' | 'reserved gate' | 'replacement'
export async function settleRelay(
  path: RecoveryPath,
  initial: AgentSessionRecord,
  session: StructuredAgentSessionHostSession,
  deps: StructuredAgentSessionConversationOpenDeps
) {
  let record = initial
  const { sessionId } = record
  const sessions = new Map([[sessionId, session]])
  const serialize = <T>(_id: string, task: () => Promise<T>) => task()
  const store = {
    ...deps.store,
    getRecord: () => record,
    getConversation: () => agentSessionConversationView(record)
  }
  const context = { sessions, serialize, deps: { ...deps, store } }
  vi.spyOn(relays, 'providerRelayRunLiveness').mockResolvedValue('gone')
  if (path === 'failed rebind' || path === 'replacement') {
    vi.spyOn(starts, 'startStructuredAgentSessionAgentForOperation').mockImplementation(
      async () => {
        const reserved = reserve(record)
        record = failRebind(path === 'replacement' ? commit(reserved, 'other-agent') : reserved)
        return {
          ok: false,
          refusal: refuseUnclassified('agent_session_ownership_unknown', 'relay ended')
        }
      }
    )
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the launch boundary is stubbed and the journal is already open.
    const attach = context as unknown as Parameters<typeof rebindKeptStructuredAgentSessionAgent>[1]
    await rebindKeptStructuredAgentSessionAgent(async () => session, attach, sessionId)
    return
  }
  vi.spyOn(relays, 'providerRelayRunUnknown').mockReturnValue(true)
  vi.spyOn(relays, 'providerRelayRouteInstalled').mockReturnValue(true)
  let settlement: Promise<unknown> | undefined
  const kept = new StructuredAgentSessionKeptOpens({
    sessions,
    serialize,
    trackStart: (start) => {
      settlement = start
      return start
    },
    logger: deps.logger,
    record: () => record,
    fence: () => record.lease.runtimeFence,
    settle: async (id, open) => settleGoneStructuredAgentSessionGeneration(context.deps, id, open)
  })
  try {
    if (path === 'released retry') {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    }
    kept.adopted(sessionId, session)
    if (path === 'reserved gate') {
      record = reserve(record)
      expect(record.lease).toMatchObject({
        runtimeFence: 3,
        claimStatus: 'reserved',
        deathEvidence: null
      })
      expect(await providerRelayRunGate(sessionId, 'unknown')).toBe('gone')
    } else {
      await vi.advanceTimersByTimeAsync(2000)
      vi.useRealTimers()
      expect(settlement).toBeDefined()
      await settlement
    }
  } finally {
    kept.dispose()
    vi.useRealTimers()
  }
}

export function liveRun(entry: string, ny: string, work: string, base: AgentSessionRecord) {
  const direct = entry === 'direct crash'
  const goneBeforeRebind = entry === 'relay gone before rebind'
  if (!direct) {
    vi.spyOn(relays, 'providerRelayRunLiveness').mockResolvedValue(
      goneBeforeRebind ? 'kept' : 'gone'
    )
  }
  const lastRunPlacement: AgentSessionRecord['lastRunPlacement'] = direct
    ? { kind: 'direct', fence: 1 }
    : { ...relayed(1, process.pid), launchFence: 1 }
  const { fence } = lastRunPlacement
  const launchedAccount = launchedAgentSessionAccount(
    {
      ...base,
      lastRunPlacement,
      launchedAccount: { fence: 1, accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: ny } }
    },
    {
      fence,
      ...(direct ? {} : { reattached: true }),
      launchedAccountHome: { variable: 'CLAUDE_CONFIG_DIR', path: direct ? ny : work }
    }
  )
  return {
    binding: work,
    transcriptHome: ny,
    launchedAccount,
    lastRunPlacement,
    goneBeforeRebind,
    lease: {
      runtimeFence: fence,
      claimStatus: 'live' as const,
      ownerProcess: identity(process.pid),
      deathEvidence: null
    }
  }
}

export function invalidRun(reason: string, ny: string, work: string) {
  const released = reason === 'released'
  const home = reason === 'unknown home' ? join(ny, 'unknown') : ny
  const withPlacement = [
    'bad placement',
    'future placement',
    'older death',
    'missing death fence',
    'stale live placement',
    'future death'
  ].includes(reason)
  const placed = {
    ...relayed(1, process.pid),
    fence: reason === 'future placement' ? 4 : reason === 'stale live placement' ? 2 : 3
  }
  const lastRunPlacement = withPlacement
    ? { ...placed, relayId: reason === 'bad placement' ? '' : placed.relayId }
    : undefined
  const death = { kind: 'exit-observed' as const, detail: 'exit', observedAt: now }
  return {
    lastRunPlacement,
    binding: work,
    transcriptHome: reason === 'other slot only' ? work : home,
    launchedAccount:
      reason === 'missing launch'
        ? undefined
        : {
            fence: reason === 'previous fence' ? 1 : placed.fence,
            accountHome: {
              variable: reason === 'wrong variable' ? 'CODEX_HOME' : 'CLAUDE_CONFIG_DIR',
              path: home
            }
          },
    lease: {
      runtimeFence: 3,
      claimStatus: released ? ('released' as const) : ('live' as const),
      ownerProcess: released ? null : identity(process.pid),
      deathEvidence:
        reason === 'missing owner fence' || reason === 'missing death fence'
          ? death
          : reason === 'older death'
            ? { ...death, ownerFence: 1 }
            : reason === 'future death'
              ? { ...death, ownerFence: 5 }
              : null
    }
  }
}
