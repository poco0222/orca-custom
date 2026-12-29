import { describe, expect, it, vi } from 'vitest'
import type * as RecipientRouting from '../messaging/recipient-routing'
import {
  recordAnnouncedPairing,
  setPairedServerAccess
} from '../../../../orchestration/db/federation/paired-server-asks-store'
import {
  settlePairedServerAsksOnRemoval,
  settleRemovedPairedServerAsks
} from '../../../../orchestration/federation/paired-server-asks/paired-server-ask-removal'
import { retireRemovedRuntimeEnvironment } from '../../../../../ipc/runtime-environments/catalog/runtime-environment-removal-cleanup'
import {
  activePairedServerAsks,
  endPairedServerAsks,
  refreshPairedServerAsks,
  type PairedServerAsksHolder
} from '../../../../orchestration/federation/paired-server-asks/paired-server-asks-loop'
import {
  setAfterRuntimeEnvironmentRemoval,
  removeWithRuntimeEnvironmentHooks,
  setBeforeRuntimeEnvironmentRemoval
} from '../../../../../ipc/runtime-environments/catalog/runtime-environment-removal-hooks'
import { listeningClients } from '../../../../orchestration/federation/client-asks/client-ask-listeners'
import { readClientAskOutcome } from '../messaging/client-ask-card'
import { usePairedServerRig } from './paired-server-rig.test-fixture'

vi.mock(
  '../../../../orchestration/federation/relay/federation-relay-scheduler',
  async (original) => ({
    ...(await original<object>()),
    federationRelayRetryDelayMs: () => 0
  })
)
vi.mock('../../../../hosts/platform-probe/host-descriptor', async (original) => ({
  ...(await original<object>()),
  getPublishedHostDescriptor: () => ({ installationId: 'install_a' })
}))
vi.mock(
  '../../../../../bots/bot-session-tabs',
  async () => (await import('../messaging/bot-recipient.test-fixture')).botSessionTabsMock
)
vi.mock(
  '../../../../../bots/bot-chat-session',
  async () => (await import('../messaging/bot-recipient.test-fixture')).botChatSessionMock
)
vi.mock(
  '../../../../../bots/bot-chat-mail-hold',
  async () => (await import('../messaging/bot-recipient.test-fixture')).botChatMailHoldMock
)
vi.mock(
  '../../../../../bots/bot-chat-status-line',
  async () => (await import('../messaging/bot-recipient.test-fixture')).botChatStatusLineMock
)
vi.mock('../messaging/recipient-routing', async (importOriginal) =>
  (await import('../messaging/bot-recipient.test-fixture')).recipientRoutingMock(
    await importOriginal<typeof RecipientRouting>()
  )
)

// A paired server going away, however it goes: what waits on it is settled, its switch goes, and a
// server added back under the same id works at once.
describe('removing a paired server', () => {
  const rig = usePairedServerRig()
  const { state, call, listening, setAccess, ask, cards, access, askerMail } = rig

  const removedServerStore = {
    getRemoteLayoutSnapshotWorkspace: () => undefined,
    setRemoteLayoutSnapshotWorkspace: () => {},
    setRemoteLayoutSnapshot: () => {},
    setHostRepoCatalogSnapshot: () => {},
    removeWorkspaceSessionHost: () => {}
  }

  it('resumes listening under a fresh session when the store refuses removal', async () => {
    await listening()
    const runtime = rig.computer.runtime
    const old = activePairedServerAsks(runtime, 'env_s')!.wire
    setBeforeRuntimeEnvironmentRemoval((id, onFailure) =>
      settlePairedServerAsksOnRemoval(runtime, id, onFailure)
    )
    const refused = new Error('store refused removal')
    try {
      await expect(
        removeWithRuntimeEnvironmentHooks('env_s', async () => {
          expect(listeningClients(rig.server.runtime, 'install_a')).toEqual([])
          throw refused
        })
      ).rejects.toBe(refused)
    } finally {
      setBeforeRuntimeEnvironmentRemoval(null)
    }
    await listening()
    const renewed = activePairedServerAsks(runtime, 'env_s')!.wire.session
    expect(renewed).not.toBe(old.session)
    expect(listeningClients(rig.server.runtime, 'install_a').map((entry) => entry.session)).toEqual(
      [renewed]
    )
    const sent = await ask()
    await vi.waitFor(async () =>
      expect((await cards()).map((card) => card.messageId)).toEqual([sent.message.id])
    )
  })

  it.each([false, true])(
    'rechecks a session ended during a status read (removed: %s)',
    async (removed) => {
      const { runtime, db } = rig.computer
      const server = {
        ...(await runtime.resolveOrchestrationWorkerServer('env_s')),
        environmentId: 'env_refresh'
      }
      const holder: PairedServerAsksHolder = { db, asksStale: true }
      await refreshPairedServerAsks(runtime, holder, server, rig.transport)
      const old = holder.asks!
      expect(old).toBeDefined()
      holder.asksStale = true
      const reading = refreshPairedServerAsks(runtime, holder, server, rig.transport)
      state.removed = removed
      endPairedServerAsks(runtime, old, { unreachable: true })
      await reading
      expect(holder.asks).toBe(activePairedServerAsks(runtime, server.environmentId))
      if (removed) {
        expect(holder.asks).toBeUndefined()
      } else {
        expect(holder.asks!.wire.session).not.toBe(old.wire.session)
      }
    }
  )

  it('accepts an older client resuming the same session after a failed removal', async () => {
    const clientAsks = { installationId: 'legacy_install', name: 'Older client', session: 'legacy' }
    const pull = (leave: boolean) =>
      rig.transport.call('env_s', 'orchestration.peerMailPull', {
        waitMs: 0,
        clientAsks: leave ? { ...clientAsks, leave } : clientAsks
      })
    expect((await pull(false)).ok).toBe(true)
    expect((await pull(true)).ok).toBe(true)
    expect(listeningClients(rig.server.runtime, 'legacy_install')).toEqual([])
    expect((await pull(false)).ok).toBe(true)
    expect(
      listeningClients(rig.server.runtime, 'legacy_install').map((entry) => entry.session)
    ).toEqual(['legacy'])
  })

  it.each([
    [
      'every desktop removal path (its removal cleanup)',
      async () => {
        setAfterRuntimeEnvironmentRemoval((environmentId) =>
          settleRemovedPairedServerAsks(rig.computer.runtime, environmentId)
        )
        await retireRemovedRuntimeEnvironment('env_s', () => {}, removedServerStore)
        setAfterRuntimeEnvironmentRemoval(null)
      }
    ],
    [
      'a removal the listening loop finds (the CLI, a headless server)',
      async () => {
        state.connected = false
      }
    ]
  ])('settles held asks and drops the switch on %s', async (_path, remove) => {
    await listening()
    await ask()
    await vi.waitFor(async () => expect(await cards()).toHaveLength(1))
    setPairedServerAccess(rig.computer.db, {
      serverKey: 'fingerprint_s',
      environmentId: 'env_s',
      state: 'allowed'
    })

    state.removed = true
    await remove()

    await vi.waitFor(() => expect(access()).toBeNull())
    expect(await cards()).toEqual([])
    await vi.waitFor(() =>
      expect(askerMail()).toEqual(["Alice's Mac was unpaired from this computer."])
    )
  })

  it('keeps a switch cleared when its pairing was removed while this computer could not settle it', async () => {
    // Removed by the CLI, while offline or on an older build: its rows stay under the old pairing.
    const db = rig.computer.db
    setPairedServerAccess(db, {
      serverKey: 'fingerprint_s',
      environmentId: 'env_gone',
      state: 'allowed'
    })
    recordAnnouncedPairing(db, 'fingerprint_s', {
      environmentId: 'env_gone',
      pairingFingerprint: 'fingerprint_old',
      serverSeenFingerprint: 'seen_old'
    })

    // The same server, paired again under a new pairing.
    await listening()

    await vi.waitFor(async () =>
      expect(await call('pairedServerAsks.servers', {})).toMatchObject({
        servers: [{ environmentId: 'env_s', access: null }]
      })
    )
    expect(access()).toBeNull()
  })

  it("sends what is owed and leaves before a person's removal deletes the pairing", async () => {
    await listening()
    await ask()
    await vi.waitFor(async () => expect(await cards()).toHaveLength(1))

    // The person's removal, while the store still holds the server.
    await settlePairedServerAsksOnRemoval(rig.computer.runtime, 'env_s')

    expect(askerMail()).toEqual(["Alice's Mac was unpaired from this computer."])
    expect(listeningClients(rig.server.runtime, 'install_a')).toEqual([])
  })

  it('refuses a switch write still on its way when the server is removed', async () => {
    await listening()
    const runtime = rig.computer.runtime
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const resolveServer = runtime.resolveOrchestrationWorkerServer.bind(runtime)
    const resolving = vi
      .spyOn(runtime, 'resolveOrchestrationWorkerServer')
      .mockImplementationOnce(async (selector) => {
        await held
        return resolveServer(selector)
      })
    const write = call('pairedServerAsks.setServerAccess', {
      environmentId: 'env_s',
      allowed: true
    })
    await vi.waitFor(() => expect(resolving).toHaveBeenCalled())

    state.removed = true
    settleRemovedPairedServerAsks(runtime, 'env_s')
    release()

    await expect(write).rejects.toThrow('no longer paired')
    expect(access()).toBeNull()
  })

  it.each([
    ['a new pairing', 'fingerprint_b'],
    ['the pairing it had (a server that kept its device token)', 'fingerprint_a']
  ])(
    'answers and switches at once for a server added back under the same id with %s',
    async (_pairing, pairing) => {
      await listening()
      await settlePairedServerAsksOnRemoval(rig.computer.runtime, 'env_s')
      state.removed = true
      settleRemovedPairedServerAsks(rig.computer.runtime, 'env_s')

      state.removed = false
      state.pairing = pairing
      await listening()
      const sent = await ask()
      await vi.waitFor(async () => expect(await cards()).toHaveLength(1))
      expect(
        await call('pairedServerAsks.decide', { messageId: sent.message.id, decision: 'allow' })
      ).toEqual({ decided: true })
      await setAccess(false)
      expect(access()).toBe('dismissed')
    }
  )

  it('settles held questions and handoffs on unpair as unanswered (Not answered), while explicit Not now stays Declined', async () => {
    await listening()
    const question = await ask({ subject: 'Unpair question' })
    const handoff = await ask({ type: 'handoff', subject: 'Unpair handoff' })
    await vi.waitFor(async () =>
      expect((await cards())[0]?.waitingMessageIds).toEqual([
        question.message.id,
        handoff.message.id
      ])
    )

    await settlePairedServerAsksOnRemoval(rig.computer.runtime, 'env_s')

    expect(readClientAskOutcome(rig.server.db, question.message.id)).toMatchObject({
      outcome: 'unanswered',
      answer: "Alice's Mac was unpaired from this computer."
    })
    expect(readClientAskOutcome(rig.server.db, handoff.message.id)).toMatchObject({
      outcome: 'unanswered',
      answer: "Alice's Mac was unpaired from this computer."
    })
    expect(
      rig.server.db.db
        .prepare('SELECT awaiting FROM peer_questions_out WHERE message_id = ?')
        .get(question.message.id)
    ).toEqual({ awaiting: null })
    expect(listeningClients(rig.server.runtime, 'install_a')).toEqual([])

    // After re-pairing, an explicit Not now still records a real decline ('dropped').
    state.pairing = 'fingerprint_b'
    await listening()
    const explicit = await ask({ subject: 'Explicit decline' })
    await vi.waitFor(async () => expect(await cards()).toHaveLength(1))
    expect(
      await call('pairedServerAsks.decide', { messageId: explicit.message.id, decision: 'not_now' })
    ).toEqual({ decided: true })
    await vi.waitFor(() =>
      expect(readClientAskOutcome(rig.server.db, explicit.message.id)).toMatchObject({
        outcome: 'dropped',
        answer: "Declined on Alice's Mac."
      })
    )
  })
})
