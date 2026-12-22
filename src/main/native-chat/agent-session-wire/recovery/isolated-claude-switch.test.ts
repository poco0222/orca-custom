import type * as Commit from '../operations/structured-agent-session-provider-switch-commit'
import type * as Handoff from '../operations/structured-agent-session-provider-handoff'
import { it, expect, vi } from 'vitest'
import { CLAUDE_STRUCTURED_AGENT } from '../../../claude/structured/claude-structured-agent-definition'
import { switchIsolatedClaude } from './isolated-claude-switch'
import { claudeRecord, NOW } from './testing/structured-agent-session-restart-resume.test-fixture'
import { commitAgentSessionProviderSwitch } from '../../../runtime/agent-session/records/agent-session-record-provider-switch'
import { activeUsageLimitCut } from './structured-agent-session-usage-limit-disposition'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { StructuredAgentSessionMutationContext } from '../operations/structured-agent-session-mutation-context'

const state = vi.hoisted(() => ({ busy: false, sends: 0, unknown: false }))
vi.mock('../../../claude-accounts/runtime-auth/primary-claude', () => ({
  workSlot: () => ({ dir: '/work' }),
  nyClaudeHome: () => '/ny',
  validateClaudeSlot: () => ({})
}))
vi.mock('../operations/structured-agent-session-message-admitted', () => ({
  sendTellingAdmitted: async () => {
    state.sends++
    if (state.unknown) {
      throw new Error('unknown')
    }
    return { ok: true }
  }
}))
vi.mock('../operations/structured-agent-session-provider-handoff', async (importOriginal) => ({
  ...(await importOriginal<typeof Handoff>()),
  buildStructuredAgentSessionProviderHandoffText: async () => 'fixture'
}))
vi.mock(
  '../operations/structured-agent-session-provider-switch-commit',
  async (importOriginal) => ({
    ...(await importOriginal<typeof Commit>()),
    sessionOwesWorkForProviderSwitch: async () => state.busy
  })
)
it.each(['/ny', '/work', 'refuse', 'throw'])(
  'retires only the triggering cut and refuses a second dispatch from %s',
  async (path) => {
    const home = { variable: 'CLAUDE_CONFIG_DIR', path: path.startsWith('/') ? path : '/ny' }
    const original: AgentSessionRecord = {
      ...claudeRecord(null),
      provider: 'claude',
      accountHome: home
    }
    const id = original.sessionId
    let live = original
    const cut = {
      turnItemId: 'turn:x',
      turnEndedAt: NOW,
      chain: 0,
      fence: 1,
      resetsAt: NOW + 60000
    }
    const write = vi.fn()
    const session = {
      params: { envelope: { expectedRuntimeFence: 1 } },
      child: null,
      journal: {
        write,
        reads: {
          input: async () => ({}),
          continuationContext: async () => ({ hasConversationHistory: true }),
          submission: async () => null,
          cursor: async () => 0
        },
        queuedMessages: { get: async () => null }
      }
    }
    const sessions = new Map()
    const ctx = {
      now: () => NOW,
      sessions,
      conversation: async () => {
        sessions.set(id, session)
        return session
      },
      openConversation: async () => session,
      serialize: async (_: string, task: () => Promise<unknown>) => task(),
      publishWorkChanged: vi.fn(),
      deps: {
        agents: { definition: (id: string) => (id === 'claude' ? CLAUDE_STRUCTURED_AGENT : null) },
        store: {
          selectWritableRecord: () => ({ kind: path === 'refuse' ? 'missing' : 'writable' }),
          readCommandReceipt: async () => ({ verdict: 'absent' }),
          requireWritableRecord: () => live,
          operationOutcomeReceipt: () => ({}),
          getConversation: () => null,
          getRecord: () => live,
          isSessionTabVisible: () => true,
          updateRecord: async (
            _: string,
            command: { commit: Parameters<typeof commitAgentSessionProviderSwitch>[1] }
          ) => {
            live = commitAgentSessionProviderSwitch(live, command.commit)
            return live
          }
        }
      }
    }
    let rejected = false
    const run = () =>
      switchIsolatedClaude(
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the fixture store and journal are accessed outside the substituted host operations.
        ctx as unknown as StructuredAgentSessionMutationContext,
        { id, record: original, home, cut },
        async (_, fn) => fn(),
        async () => true,
        async () => cut,
        () => {
          if (path === 'throw' && live.providerHandoff) {
            rejected = true
            throw new Error('disabled')
          }
          return true
        }
      )
    state.busy = true
    state.sends = 0
    expect(await run()).toBe(false)
    expect(live).toBe(original)
    state.busy = false
    state.unknown = path === '/work'
    if (path === 'refuse' || path === 'throw') {
      expect(await run()).toBe(false)
      expect(rejected).toBe(path === 'throw')
      expect(live.accountHome).toEqual(home)
      expect(live.providerHandleChain).toEqual(original.providerHandleChain)
      expect(live.lease.runtimeFence).toBe(3)
      expect(activeUsageLimitCut(live, cut)).toBe(cut)
      expect(write).not.toHaveBeenCalled()
      expect(state.sends).toBe(0)
      return
    }
    if (state.unknown) {
      await expect(run()).rejects.toThrow('unknown')
    } else {
      expect(await run()).toBe(true)
    }
    expect(live.accountHome).toEqual({ ...home, path: path === '/work' ? '/ny' : '/work' })
    expect(activeUsageLimitCut(live, cut)).toBeNull()
    expect(await run()).toBe(false)
    expect(state.sends).toBe(1)
  }
)
