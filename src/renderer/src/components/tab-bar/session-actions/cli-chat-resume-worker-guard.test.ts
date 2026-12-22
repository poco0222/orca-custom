import { describe, expect, it, vi } from 'vitest'
import type { AgentStatusOrchestrationContext } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { makePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { toWebTerminalSurfaceTabId } from '../../../../../shared/workspace-layout/terminal-surface-id'
import { useAppStore } from '@/store/index'
import { tabHasUnsettledWorkerDispatch } from './cli-chat-resume-worker-guard'
import { resolvePaneResumeInNewChatOffer } from './tab-session-history-switch'

vi.mock('@/lib/agent-session/launch/routing/agent-session-launch-plan', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  structuredAgentSessionLaunchFeasible: () => true
}))
vi.mock('@/lib/agent-session/identity/pane-agent-conversations', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  resolvePaneLastAgentConversation: (
    _state: unknown,
    pane: { worktreeId: string; paneKey: string }
  ) => ({
    ...pane,
    tabId: pane.paneKey.split(':')[0],
    agent: 'pi',
    executionHostId: 'local',
    providerSession: { key: 'session_id', id: 'conversation-1' }
  })
}))

const LEAF = '11111111-1111-4111-8111-111111111111'
const SIBLING = '22222222-2222-4222-8222-222222222222'
const HOST = 'runtime:env-1'

const dispatch = (
  dispatchStatus?: AgentStatusOrchestrationContext['dispatchStatus'],
  dispatchId = 'dispatch-1'
): AgentStatusOrchestrationContext => ({
  taskId: 'task-1',
  dispatchId,
  ...(dispatchStatus ? { dispatchStatus } : {})
})

function blocked(args: {
  host?: string
  tabId?: string
  bindings?: Record<string, string>
  contexts?: Record<string, AgentStatusOrchestrationContext>
  rows?: Record<string, AgentStatusOrchestrationContext | undefined>
}): boolean {
  const { host = 'local', tabId = 'tab-1', contexts = {}, rows = {} } = args
  const state = {
    ...useAppStore.getInitialState(),
    runtimeAgentOrchestrationByPaneKey: host === 'local' ? contexts : {},
    remoteAgentOrchestrationByHost: host === 'local' ? {} : { [host]: contexts },
    agentStatusByPaneKey: new Map(
      Object.entries(rows).map(([paneKey, orchestration]) => [paneKey, { paneKey, orchestration }])
    ),
    terminalLayoutsByTabId: {
      [tabId]: {
        root: null,
        activeLeafId: LEAF,
        expandedLeafId: null,
        ptyIdsByLeafId: args.bindings ?? { [LEAF]: 'pty-1' }
      }
    }
  }
  return tabHasUnsettledWorkerDispatch(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: status rows carry only the fields the guard reads.
    state as unknown as Parameters<typeof tabHasUnsettledWorkerDispatch>[0],
    tabId,
    makePaneKey(tabId, LEAF),
    host
  )
}

describe('tabHasUnsettledWorkerDispatch', () => {
  const pane = makePaneKey('tab-1', LEAF)
  const sibling = makePaneKey('tab-1', SIBLING)

  it.each(['local', HOST])('leaves an ordinary terminal alone on %s', (host) => {
    expect(blocked({ host })).toBe(false)
    expect(blocked({ host, rows: { [pane]: undefined } })).toBe(false)
  })

  it('blocks a running worker and frees it once the Dispatch settles', () => {
    expect(blocked({ contexts: { [pane]: dispatch('pending') } })).toBe(true)
    expect(blocked({ contexts: { [pane]: dispatch('dispatched') } })).toBe(true)
    for (const status of ['completed', 'failed', 'circuit_broken'] as const) {
      expect(
        blocked({
          contexts: { [pane]: dispatch(status) },
          rows: { [pane]: dispatch('dispatched') }
        })
      ).toBe(false)
    }
  })

  it('blocks a worker whose host reports no Dispatch status, since closing would fail it', () => {
    expect(blocked({ rows: { [pane]: dispatch() } })).toBe(true)
  })

  it('keeps a newer Dispatch on the row blocking while the runtime map still shows the settled one', () => {
    expect(
      blocked({
        contexts: { [pane]: dispatch('completed') },
        rows: { [pane]: dispatch('dispatched', 'dispatch-2') }
      })
    ).toBe(true)
  })

  it('blocks for a worker in another split of the tab, but not for a pane the close cannot reach', () => {
    const contexts = { [sibling]: dispatch('dispatched') }
    expect(blocked({ contexts, bindings: { [LEAF]: 'pty-1', [SIBLING]: 'pty-2' } })).toBe(true)
    expect(blocked({ contexts, bindings: { [LEAF]: 'pty-1', [SIBLING]: '' } })).toBe(false)
    expect(blocked({ contexts: { [makePaneKey('tab-2', LEAF)]: dispatch('dispatched') } })).toBe(
      false
    )
  })

  it('reads a remote worker by the host pane key behind its mirrored tab', () => {
    const mirrored = {
      tabId: toWebTerminalSurfaceTabId('tab-1'),
      contexts: { [pane]: dispatch('dispatched') }
    }
    expect(blocked({ ...mirrored, host: HOST })).toBe(true)
    expect(blocked({ ...mirrored, host: 'local' })).toBe(false)
  })
})

it('withdraws Continue in chat as soon as the terminal takes a Dispatch, and offers it again after', () => {
  const pane = { worktreeId: 'repo::/tmp/wt', paneKey: makePaneKey('tab-1', LEAF) }
  const offer = (status?: AgentStatusOrchestrationContext['dispatchStatus']) =>
    resolvePaneResumeInNewChatOffer(
      {
        ...useAppStore.getInitialState(),
        repos: [
          { id: 'repo', path: '/tmp/repo', displayName: 'repo', badgeColor: '#000000', addedAt: 1 }
        ],
        runtimeAgentOrchestrationByPaneKey: status ? { [pane.paneKey]: dispatch(status) } : {}
      },
      new Map(),
      pane
    )
  expect(offer()).toBe('available')
  expect(offer('dispatched')).toBeNull()
  expect(offer('completed')).toBe('available')
})
