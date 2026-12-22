import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfirmationDialogOptions } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useAppStore } from '@/store/index'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  prepareChat: vi.fn(),
  prepareRow: vi.fn(),
  launch: vi.fn(),
  notify: vi.fn(),
  hostScope: 'local'
}))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: mocks.rpc }))
vi.mock('@/lib/agent-session/resume/cli-fork/native-chat-cli-fork-preparation', () => ({
  prepareNativeChatCliFork: mocks.prepareChat
}))
vi.mock(
  '@/lib/agent-session/resume/history/ai-vault-session-resume-preparation',
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    prepareAiVaultSessionForFork: mocks.prepareRow
  })
)
vi.mock('@/lib/agent-session/resume/history/launch-ai-vault-session-and-reveal', () => ({
  launchAiVaultSessionAndReveal: mocks.launch
}))
vi.mock('../../right-sidebar/ai-vault/session-actions/ai-vault-session-launch-feedback', () => ({
  notifyAiVaultSessionPreparationFailure: mocks.notify
}))
vi.mock('./tab-session-history-switch', () => ({
  resolveNativeChatCliForkIdentity: () => ({ executionHostScope: mocks.hostScope })
}))

import { launchAiVaultCliFork } from '../../right-sidebar/ai-vault/session-actions/ai-vault-session-cli-fork'
import { runNativeChatCliFork } from './native-chat-cli-fork-run'

const WORKTREE = 'repo::/tmp/wt'
const tab = { id: 'tab-1', worktreeId: WORKTREE }
const initial = useAppStore.getState()

function fromTab(confirm: (options: ConfirmationDialogOptions) => Promise<boolean>) {
  const subject = {
    kind: 'chat',
    sessionId: 'chat-1',
    workspaceId: WORKTREE,
    request: { executionHostScope: 'local' }
  }
  return runNativeChatCliFork({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the run reads only these subject fields before preparing.
    subject: subject as unknown as Parameters<typeof runNativeChatCliFork>[0]['subject'],
    tab,
    agent: 'claude',
    confirm
  })
}

function fromHistory(confirm: (options: ConfirmationDialogOptions) => Promise<boolean>) {
  const session = {
    id: 'row-1',
    agent: 'claude',
    executionHostId: 'local',
    structuredSession: { sessionId: 'chat-1', workspaceId: WORKTREE }
  }
  return launchAiVaultCliFork({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the fork reads only these row fields before preparing.
    session: session as unknown as Parameters<typeof launchAiVaultCliFork>[0]['session'],
    worktreeId: WORKTREE,
    confirm
  })
}

describe('forking a chat with queued prompts into a terminal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.hostScope = 'local'
    mocks.rpc.mockResolvedValue({ ok: true, page: { submissions: [] } })
    useAppStore.setState({
      unifiedTabsByWorktree: {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the run matches the source tab by these fields.
        [WORKTREE]: [
          { id: 'tab-1', contentType: 'agent-session', entityId: 'chat-1' }
        ] as unknown as (typeof initial.unifiedTabsByWorktree)[string]
      }
    })
  })
  afterEach(() => useAppStore.setState(initial, true))

  it.each([
    ['the chat tab', fromTab],
    ['session history', fromHistory]
  ])('copies and opens nothing when Cancel is chosen from %s', async (_name, fork) => {
    const confirm = vi.fn(async () => false)
    await fork(confirm)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(mocks.prepareChat).not.toHaveBeenCalled()
    expect(mocks.prepareRow).not.toHaveBeenCalled()
    expect(mocks.launch).not.toHaveBeenCalled()
    expect(mocks.notify).not.toHaveBeenCalled()
    // Cancel frees the chat, so a later try asks again.
    await fork(confirm)
    expect(confirm).toHaveBeenCalledTimes(2)
  })

  it('asks once when the tab and history start the same chat together', async () => {
    let answer: (value: boolean) => void = () => {}
    const confirm = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)))
    const first = fromTab(confirm)
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    await fromHistory(confirm)
    expect(confirm).toHaveBeenCalledTimes(1)
    answer(false)
    await first
  })

  it('withdraws the question and opens nothing when the chat moves to another host', async () => {
    let signal: AbortSignal | undefined
    const confirm = vi.fn((options: ConfirmationDialogOptions) => {
      signal = options.signal
      return new Promise<boolean>((resolve) =>
        // A click that lands as the host changes still answers yes.
        options.signal?.addEventListener('abort', () => resolve(true))
      )
    })
    const run = fromTab(confirm)
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    mocks.hostScope = 'runtime:env-2'
    useAppStore.setState({ agentStatusEpoch: initial.agentStatusEpoch + 1 })
    await run
    expect(signal?.aborted).toBe(true)
    expect(mocks.prepareChat).not.toHaveBeenCalled()
    expect(mocks.launch).not.toHaveBeenCalled()
  })
})
