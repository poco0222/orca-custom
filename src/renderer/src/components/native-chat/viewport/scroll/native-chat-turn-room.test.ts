import { describe, expect, it } from 'vitest'
import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import { agentJournalSubmissionKey } from '../../../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { projectStructuredAgentSessionMessages } from '../../../../../../shared/agent-session/view/structured-agent-session-message-projection'
import type {
  NativeChatMessage,
  NativeChatRole
} from '../../../../../../shared/native-chat/native-chat-types'
import type { NativeChatTranscriptSlot } from '../../conversation/slots/native-chat-transcript-slots'
import {
  nativeChatSlotKey,
  splitNativeChatSlotsWaitingBehindLiveTurn
} from '../../conversation/slots/native-chat-transcript-slot-selection'
import { settleNativeChatTurnRoom } from './native-chat-turn-room'

const slotOf = (message: NativeChatMessage): NativeChatTranscriptSlot => ({
  kind: 'message',
  message,
  turnKey: undefined,
  activeTurnIsWorking: false,
  trailingRun: false,
  receipt: undefined,
  status: undefined,
  folded: false,
  drawsMessage: true,
  turnFolds: false,
  turnDiff: undefined,
  openedPullRequests: undefined,
  estimatedHeight: 24
})
const slot = (id: string, role: NativeChatRole = 'user', text = id): NativeChatTranscriptSlot =>
  slotOf({ id, role, source: 'transcript', timestamp: 1, blocks: [{ type: 'text', text }] })
const key = (id: string): string => nativeChatSlotKey(slot(id))
const history = [slot('q1'), slot('a1', 'assistant')]
const opened = settleNativeChatTurnRoom({ expected: 'echo' }, [
  ...history,
  slot('echo', 'user', 'Why?')
])

const sentKey = agentJournalSubmissionKey
const sends = (dispatchState: 'accepted' | 'rejected'): AgentJournalSubmission[] => [
  {
    clientMessageId: 'ours',
    fence: 1,
    payloadFingerprint: 'ours',
    dispatchState,
    providerItemId: null,
    reason: dispatchState === 'rejected' ? 'The agent could not take it.' : null,
    submittedAt: 1,
    resolvedAt: 2
  }
]
const journal = ['q1', sentKey('ours')].map((itemId, index): AgentJournalRenderItem => ({
  itemId,
  revision: 0,
  sequence: index + 1,
  observedAt: index + 1,
  body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'ours' }] }
}))
/** The rows the transcript draws for that journal, split as the list splits them. */
const drawn = (submissions: AgentJournalSubmission[]): readonly NativeChatTranscriptSlot[] =>
  splitNativeChatSlotsWaitingBehindLiveTurn(
    projectStructuredAgentSessionMessages(journal, [], submissions).map(slotOf),
    journal,
    false,
    submissions
  ).slots

describe('settleNativeChatTurnRoom', () => {
  it('stays with the message sent when another is steered in or older ones page in', () => {
    expect(opened.opened?.key).toBe(key('echo'))
    const later = [slot('q0'), ...history, slot('echo', 'user', 'Why?'), slot('steer')]
    expect(settleNativeChatTurnRoom(opened, later)).toBe(opened)
  })

  it('follows the message when its saved row replaces the echo', () => {
    const saved = [...history, slot('saved', 'user', ' Why? '), slot('steer')]
    expect(settleNativeChatTurnRoom(opened, saved).opened?.key).toBe(key('saved'))
  })

  it('closes when the message is gone, whatever arrives in its place', () => {
    expect(settleNativeChatTurnRoom(opened, history).opened).toBeUndefined()
    const other = [...history, slot('elsewhere')]
    expect(settleNativeChatTurnRoom(opened, other).opened).toBeUndefined()
  })

  it('closes when the host refuses the message where it stands, and opens for the next one', () => {
    const accepted = drawn(sends('accepted'))
    const room = settleNativeChatTurnRoom({ expected: sentKey('ours') }, accepted)
    expect(room.opened?.key).toBe(sentKey('ours'))

    // The refused row keeps its id and its place in the transcript.
    const refused = drawn(sends('rejected'))
    expect(refused.map(nativeChatSlotKey)).toEqual(accepted.map(nativeChatSlotKey))
    const closed = settleNativeChatTurnRoom(room, refused)
    expect(closed.opened).toBeUndefined()
    // An outside question takes nothing over, whether it says the same or lands in the same update.
    const outside = [...refused, slot('elsewhere', 'user', 'ours')]
    expect(settleNativeChatTurnRoom(closed, outside).opened).toBeUndefined()
    expect(settleNativeChatTurnRoom(room, outside).opened).toBeUndefined()

    const next = settleNativeChatTurnRoom({ ...closed, expected: sentKey('next') }, [
      ...outside,
      slot(sentKey('next'))
    ])
    expect(next.opened?.key).toBe(sentKey('next'))
  })
})
