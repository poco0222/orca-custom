import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfirmationDialogOptions } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { publishStructuredAgentSessionSends } from '@/components/native-chat/session/structured/delivery/structured-agent-session-pending-sends'
import { RuntimeConnectionChangedBeforeSendError } from '@/runtime/rpc/calls/runtime-rpc-result'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: rpc }))

import { confirmNativeChatCliForkQueuedPrompts } from './native-chat-cli-fork-queued'

const queued = (messageId: string) => ({
  messageId,
  position: 1,
  state: 'waiting',
  body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: messageId }] }
})
const page = (extra: object) => ({ ok: true, page: { submissions: [], working: true, ...extra } })

function ask(answer: boolean, signal?: AbortSignal) {
  const confirm = vi.fn(async (_options: ConfirmationDialogOptions) => answer)
  const result = confirmNativeChatCliForkQueuedPrompts({
    sessionId: 'chat-1',
    executionHostScope: 'runtime:env-1',
    pairingRevision: 7,
    signal,
    confirm
  })
  return { confirm, result }
}

describe('confirmNativeChatCliForkQueuedPrompts', () => {
  beforeEach(() => {
    rpc.mockReset()
    publishStructuredAgentSessionSends('chat-1', { entries: [] })
  })

  it('says the queue is unknown when an older host omits queuedMessages', async () => {
    rpc.mockResolvedValue(page({}))
    const { confirm, result } = ask(true)
    await expect(result).resolves.toBe(true)
    expect(confirm.mock.calls[0]![0].description).toContain("couldn't check")
  })

  it.each([[null], [[]]])(
    'opens without asking when the host reports %j',
    async (queuedMessages) => {
      rpc.mockResolvedValue(page({ queuedMessages }))
      const { confirm, result } = ask(false)
      await expect(result).resolves.toBe(true)
      expect(confirm).not.toHaveBeenCalled()
    }
  )

  it('counts queued prompts, says they may still run in the chat, and honors Cancel', async () => {
    rpc.mockResolvedValue(page({ queuedMessages: [queued('a'), queued('b')] }))
    const { confirm, result } = ask(false)
    await expect(result).resolves.toBe(false)
    const { description, initialFocus } = confirm.mock.calls[0]![0]
    expect(description).toContain('2 queued prompts')
    expect(description).toContain('stay in the chat and may still run there')
    expect(initialFocus).toBe('cancel')
    // Only a read: the queue itself is never changed.
    expect(rpc.mock.calls.map((call) => call[1])).toEqual(['agentSession.history'])
  })

  // Without nextQueuedMessageId the pause alone decides whether an unanswered send queues or starts a turn.
  it.each([
    ['sending on its own', null, '2 queued prompts'],
    ['paused', { reason: 'stopped' }, '1 queued prompt.']
  ])('counts an unanswered send against a queue %s', async (_name, queuePause, expected) => {
    publishStructuredAgentSessionSends('chat-1', {
      entries: [
        {
          clientMessageId: 'unanswered',
          sessionId: 'chat-1',
          body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'next' }] },
          previewUris: [],
          queuedAt: 1,
          delivery: 'queue-if-active',
          phase: 'sending',
          issued: true
        }
      ]
    })
    rpc.mockResolvedValue(page({ working: false, queuedMessages: [queued('a')], queuePause }))
    const { confirm, result } = ask(false)
    await expect(result).resolves.toBe(false)
    expect(confirm.mock.calls[0]![0].description).toContain(expected)
  })

  it('stops without asking when the source is abandoned during the read', async () => {
    const controller = new AbortController()
    rpc.mockReturnValue(new Promise(() => {}))
    const { confirm, result } = ask(true, controller.signal)
    controller.abort()
    await expect(result).resolves.toBe(false)
    expect(confirm).not.toHaveBeenCalled()
  })

  it('refuses after the host changed, but asks when the read only timed out', async () => {
    rpc.mockRejectedValue(new RuntimeConnectionChangedBeforeSendError('host changed'))
    const changed = ask(true)
    await expect(changed.result).rejects.toThrow('conversation host is unavailable')
    expect(changed.confirm).not.toHaveBeenCalled()

    rpc.mockRejectedValue(new Error('Request timed out'))
    const timedOut = ask(false)
    await expect(timedOut.result).resolves.toBe(false)
    expect(timedOut.confirm.mock.calls[0]![0].description).toContain("couldn't check")
  })
})
