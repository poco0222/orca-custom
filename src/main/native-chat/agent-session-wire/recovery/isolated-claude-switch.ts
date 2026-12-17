import { nextAgentSessionFence } from '../../../../shared/agent-session/lifecycle/leases/agent-session-next-fence'
import { canRestorePreviousProviderHandleChain } from '../../../runtime/agent-session/records/agent-session-record-provider-switch'
import {
  validateClaudeSlot,
  workSlot,
  nyClaudeHome
} from '../../../claude-accounts/runtime-auth/primary-claude'
import type {
  AutomaticAccountSwitchCut,
  HostAutomaticAccountSwitchRequest
} from '../../../providers/accounts/automatic-switch-adapter'
import type { StructuredAgentSessionMutationContext } from '../operations/structured-agent-session-mutation-context'
import {
  commitProviderSwitchOnRecord,
  sessionOwesWorkForProviderSwitch
} from '../operations/structured-agent-session-provider-switch-commit'
import { buildStructuredAgentSessionProviderHandoffText } from '../operations/structured-agent-session-provider-handoff'
import { sendStructuredAgentSessionTurn } from '../operations/structured-agent-session-host-mutations'
import { usageLimitContinueMutation } from './structured-agent-session-usage-limit-continue-message'
import { sameAccountHome } from './structured-agent-session-usage-limit-relaunch'
import {
  cancelsCut,
  isUsageLimitChatOpen
} from './structured-agent-session-usage-limit-disposition'
import {
  usageLimitContinueIdentity,
  type HostUsageLimitCut
} from './structured-agent-session-usage-limit-chain'

export async function switchIsolatedClaude(
  context: StructuredAgentSessionMutationContext,
  entry: AutomaticAccountSwitchCut,
  commit: HostAutomaticAccountSwitchRequest['commitAtCut'],
  room: (work: boolean, refresh: boolean) => Promise<boolean>,
  read: (id: string) => Promise<HostUsageLimitCut | null>,
  enabled: () => boolean
) {
  const { id, record, cut, home } = entry
  const work = workSlot()
  const ny = nyClaudeHome()
  const { store } = context.deps
  if (
    !work ||
    !ny ||
    !record ||
    record.provider !== 'claude' ||
    !('path' in home) ||
    !sameAccountHome(home, record.accountHome) ||
    entry.onward ||
    cut.signedOut ||
    cut.chain !== 0 ||
    cut.fence === undefined ||
    record.providerHandoff ||
    record.stagedTargetSelection ||
    !record.providerHandleChain.length ||
    (cut.resetsAt !== undefined && cut.resetsAt <= context.now())
  ) {
    return false
  }
  const toWork = home.path === ny
  if (!toWork && home.path !== work.dir) {
    return false
  }
  const target = toWork ? work.dir : ny
  if (!(await room(toWork, true))) {
    return false
  }
  const session = context.sessions.get(id) ?? (await context.conversation(id))
  if (!session) {
    return false
  }
  const current = async () => {
    const latest = store.getRecord(id)
    const event = await read(id)
    return enabled() &&
      latest?.provider === 'claude' &&
      sameAccountHome(latest.accountHome, home) &&
      !latest.providerHandoff &&
      !latest.stagedTargetSelection &&
      latest.rewind?.phase !== 'prepared' &&
      latest.rewind?.phase !== 'provider-succeeded' &&
      !(await session.journal.reads.input({ kind: 'first-queued' })).submission &&
      !cancelsCut(latest.usageLimitContinueCancel, cut) &&
      isUsageLimitChatOpen(store, id) &&
      event &&
      event.chain === 0 &&
      !event.signedOut &&
      event.fence === cut.fence &&
      event.turnEndedAt === cut.turnEndedAt &&
      usageLimitContinueIdentity(event) === usageLimitContinueIdentity(cut) &&
      context.sessions.get(id) === session &&
      !(await sessionOwesWorkForProviderSwitch(context, id, session)) &&
      (await room(toWork, false))
      ? latest
      : null
  }
  const previousParams = session.params
  let original = record
  const prepared = await commit(entry, async () => {
    if (
      !(await current()) ||
      !(await buildStructuredAgentSessionProviderHandoffText(
        session.journal,
        '',
        record.lease.runtimeFence
      ))
    ) {
      return
    }
    await validateClaudeSlot(target)
    if (session.child) {
      await context.stopAgent(id, { cause: 'evict', resting: true })
    }
    const latest = await current()
    if (
      !latest ||
      session.child ||
      latest.lease.ownerProcess !== null ||
      latest.lease.claimStatus !== 'released'
    ) {
      return
    }
    const mutation = await usageLimitContinueMutation({
      sessionId: id,
      cut,
      at: context.now(),
      expectedRuntimeFence: nextAgentSessionFence(latest.lease)
    })
    original = latest
    const moved = await commitProviderSwitchOnRecord(context, id, session, latest, {
      provider: 'claude',
      accountHome: { ...home, path: target },
      options: latest.options,
      permissionMode: latest.permissionMode,
      isolated: true
    })
    return { moved, mutation }
  })
  if (!prepared?.moved.providerHandoff) {
    return false
  }
  // The persisted switch fence retires this cut, including after an ambiguous send or a restart.
  const { moved, mutation } = prepared
  const fence = moved.lease.runtimeFence

  let admitted = false
  const result = await sendStructuredAgentSessionTurn(
    context,
    { callerKey: 'trusted-local:usage-limit-continue' },
    {
      ...mutation,
      beforeRun: async () => {
        const ready = await room(toWork, false)
        const latest = store.getRecord(id)
        if (
          !enabled() ||
          latest?.lease.runtimeFence !== fence ||
          !latest.providerHandoff ||
          !sameAccountHome(latest.accountHome, moved.accountHome) ||
          cancelsCut(latest.usageLimitContinueCancel, cut) ||
          !isUsageLimitChatOpen(store, id) ||
          !ready
        ) {
          throw new Error('Claude continuation superseded')
        }
        admitted = true
      }
    }
  ).catch((error: unknown) => {
    if (admitted) {
      throw error
    }
    return { ok: false }
  })
  if (
    !result.ok &&
    'refusal' in result &&
    result.refusal.code === 'agent_session_operation_unknown'
  ) {
    return false
  }
  if (!result.ok) {
    await context.serialize(id, async () => {
      const latest = store.getRecord(id)
      const operation = mutation.envelope.clientOperationId
      if (
        latest?.lease.runtimeFence !== fence ||
        latest.lease.ownerProcess !== null ||
        latest.lease.claimStatus !== 'released' ||
        session.child ||
        context.sessions.get(id) !== session ||
        !canRestorePreviousProviderHandleChain(latest, 'claude', home) ||
        (await session.journal.reads.submission(operation)) ||
        (await session.journal.queuedMessages.get(operation)) ||
        (await sessionOwesWorkForProviderSwitch(context, id, session))
      ) {
        return
      }
      const restored = await store.updateRecord(id, {
        kind: 'commit-provider-switch',
        commit: {
          provider: 'claude',
          accountHome: home,
          rollbackIsolated: original,
          now: context.now()
        }
      })
      session.params = {
        ...previousParams,
        envelope: { ...previousParams.envelope, expectedRuntimeFence: restored.lease.runtimeFence }
      }
      context.publishWorkChanged(id)
    })
  }
  return result.ok
}
