import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  mocks,
  SESSION,
  deferredCalls,
  refusedSend,
  flush,
  send
} from '@/components/native-chat/session/structured/delivery/structured-agent-session-message-sender.test-fixture'
import {
  resetStructuredAgentSessionSendsForTests,
  stopStructuredAgentSessionSends
} from '@/components/native-chat/session/structured/delivery/structured-agent-session-message-sender'
import { getStructuredAgentSessionSendNotice } from '@/components/native-chat/session/structured/delivery/structured-agent-session-pending-sends'
import { noteStructuredAgentSessionFence } from '@/components/native-chat/session/structured/delivery/structured-agent-session-send-attempt'

// An answer card keeps its own text, so nothing goes back to the composer; a refusal must still
// say so in the chat, while a withdrawal or an unconfirmed send says nothing.

beforeEach(() => {
  vi.useFakeTimers()
  mocks.call.mockReset()
  mocks.handBack.mockClear()
  mocks.compatible.mockReset()
  mocks.compatible.mockResolvedValue(undefined)
  noteStructuredAgentSessionFence(SESSION, 4)
})
afterEach(() => {
  resetStructuredAgentSessionSendsForTests()
  vi.useRealTimers()
})

const kept = { callerKeepsText: true, noticeWhenReturned: true } as const

it('says a refused answer was not sent, keeps it out of the composer, and clears on resend', async () => {
  mocks.call.mockResolvedValueOnce(refusedSend)
  const answer = send('> Pause it?\n\nyes', kept)
  expect(await answer.outcome).toBe('returned')
  expect(mocks.handBack).not.toHaveBeenCalled()
  expect(getStructuredAgentSessionSendNotice(SESSION)).toContain('Your message was not sent.')
  expect(getStructuredAgentSessionSendNotice(SESSION)).not.toContain("Couldn't save")
  deferredCalls()
  send('> Pause it?\n\nyes', kept)
  expect(getStructuredAgentSessionSendNotice(SESSION)).toBeNull()
})

it('stays quiet for an answer withdrawn before it left, or one whose outcome is unknown', async () => {
  deferredCalls()
  const withdrawn = send('> Pause it?\n\nyes', kept)
  stopStructuredAgentSessionSends(SESSION)
  await flush()
  expect(['returned', 'dropped']).toContain(await withdrawn.outcome)
  expect(getStructuredAgentSessionSendNotice(SESSION)).toBeNull()
  mocks.call.mockRejectedValue(new Error('connection closed'))
  const unknown = send('> Pause it?\n\nyes', kept)
  expect(await unknown.outcome).toBe('unconfirmed')
  expect(getStructuredAgentSessionSendNotice(SESSION)).toBeNull()
})

it('leaves other senders that keep their text to say it themselves', async () => {
  mocks.call.mockResolvedValueOnce(refusedSend)
  const other = send('continue', { callerKeepsText: true })
  expect(await other.outcome).toBe('returned')
  expect(getStructuredAgentSessionSendNotice(SESSION)).toBeNull()
})
