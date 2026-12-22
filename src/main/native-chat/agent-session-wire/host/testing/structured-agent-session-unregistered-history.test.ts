import { expect, it } from 'vitest'
import {
  claudeAndCodexDeclared,
  structuredAgentsDeclaringNothing
} from '../../providers/testing/structured-agent-session-adapter-router.test-fixture'
import { HOST_TEST_SESSION as sessionId } from './structured-agent-session-host-test-data.test-fixture'
import { createQueuedMessageTestRig } from './structured-agent-session-queued-message-rig.test-fixture'

it('keeps the journal readable but rejects new messages after the provider is removed', async () => {
  const hostDeps = { agents: claudeAndCodexDeclared() }
  const rig = await createQueuedMessageTestRig({ hostDeps, agent: 'claude', restartable: true })
  try {
    await rig.workingSend()
    hostDeps.agents = structuredAgentsDeclaringNothing([hostDeps.agents.definition('codex')!])
    await rig.crashRestartHostFromDisk()
    const history = await rig.host.history({ sessionId, direction: 'tail' })
    expect(history.ok && JSON.stringify(history.page)).toContain('work on this')
    const send = rig.send('new message', 'queue-if-active', { targetSelection: { agent: 'codex' } })
    expect(await send.result).toMatchObject({
      ok: false,
      refusal: { code: 'structured_agent_session_unsupported' }
    })
    expect(await rig.submission(send.id)).toBeFalsy()
    expect(rig.store.getRecord(sessionId)?.provider).toBe('claude')
  } finally {
    await rig.dispose()
  }
})
