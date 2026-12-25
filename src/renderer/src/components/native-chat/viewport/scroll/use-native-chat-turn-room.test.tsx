// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { useImperativeHandle } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { agentJournalSubmissionKey } from '../../../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { createStructuredAgentSessionOptionState } from '../../../../../../shared/agent-session/options/structured-agent-session-options'
import { structuredAgentSessionOptionSnapshot } from '../../../../../../shared/agent-session/options/view/structured-agent-session-option-snapshot'
import { dispatchStructuredAgentSessionComposerCommand } from '../../../../../../shared/agent-session/view/structured-agent-session-composer'
import type { NativeChatStructuredComposerTransport } from '../../composer/submit/native-chat-structured-composer-transport'
import { useNativeChatStructuredComposerSend } from '../../composer/submit/use-native-chat-structured-composer-send'
import type { NativeChatTranscriptSlot } from '../../conversation/slots/native-chat-transcript-slots'
import { clearNativeChatComposerDraftsForTests } from '../../drafts/native-chat-draft-reset'
import { useNativeChatRevealLatest } from '../../messages/actions/use-native-chat-reveal-latest'
import {
  getStructuredAgentSessionPendingSends,
  publishStructuredAgentSessionSends
} from '../../session/structured/delivery/structured-agent-session-pending-sends'
import { takeStructuredAgentSessionSendSlot } from '../../session/structured/delivery/structured-agent-session-send-slot'
import { useNativeChatTurnRoom } from './use-native-chat-turn-room'

vi.mock('@/components/native-chat/telemetry/native-chat-telemetry', () => ({
  emitNativeChatMessageSent: vi.fn()
}))

const SESSION = 'turn-room'
const snapshot = structuredAgentSessionOptionSnapshot({
  ...createStructuredAgentSessionOptionState('codex', null),
  interactionModeSupported: true
})
const question = (id: string): NativeChatTranscriptSlot => ({
  kind: 'message',
  message: {
    id,
    role: 'user',
    source: 'transcript',
    timestamp: 1,
    blocks: [{ type: 'text', text: id }]
  },
  turnKey: undefined,
  activeTurnIsWorking: false,
  trailingRun: false,
  receipt: undefined,
  status: undefined,
  folded: false,
  drawsMessage: true,
  turnFolds: false,
  turnDiff: undefined,
  estimatedHeight: 24
})
const history = [question('q1')]

/** The composer's real send chain over the pane's room, with the host's answer to a send. */
function pane(admit: boolean | 'queued') {
  const hook = renderHook(
    ({ slots, isWorking }: { slots: NativeChatTranscriptSlot[]; isWorking: boolean }) => {
      const { messageListRef, revealLatest, captureRevealSent } = useNativeChatRevealLatest()
      const { roomKey, expectSend } = useNativeChatTurnRoom({
        slots,
        isWorking,
        transcriptKey: 'a'
      })
      useImperativeHandle(messageListRef, () => ({
        revealLatest: () => {},
        readerAtEnd: () => true,
        expectSend,
        revealFindMatch: () => {},
        revealFindRow: () => {},
        messageCopyText: () => null
      }))
      const structuredTransport: NativeChatStructuredComposerTransport = {
        capturePresentation: () => () => true,
        send: (text) =>
          admit !== false && takeStructuredAgentSessionSendSlot({ sessionId: SESSION, text })
            ? admit
            : false,
        dispatchCommand: (text, onSent, options) =>
          dispatchStructuredAgentSessionComposerCommand(
            text,
            {
              agent: 'codex',
              snapshot,
              invokeAction: async () => true,
              setOption: async () => true
            },
            onSent,
            options
          ),
        optionsSurface: {
          getSnapshot: () => snapshot,
          setOption: vi.fn(),
          invokeAction: vi.fn(),
          subscribe: () => () => {}
        },
        optionSnapshot: snapshot,
        onError: vi.fn(),
        onSubmitted: revealLatest,
        captureAdmittedReveal: captureRevealSent,
        runtime: 'local',
        sessionId: SESSION,
        runtimeEnvironmentId: null
      }
      const send = useNativeChatStructuredComposerSend({
        agent: 'codex',
        draftScopeKey: 'agent-session:turn-room',
        imageAttachments: [],
        structuredTransport,
        isComposing: () => false,
        classifySend: () => 'chat',
        clearSkillOrigin: vi.fn(),
        setDraft: vi.fn(),
        setCaret: vi.fn()
      })
      return { roomKey, send }
    },
    { initialProps: { slots: history, isWorking: false } }
  )
  const draw = (...ids: string[]): void =>
    hook.rerender({ slots: [...history, ...ids.map(question)], isWorking: false })
  return {
    hook,
    draw,
    send: (text: string) => act(async () => void (await hook.result.current.send(text))),
    roomKey: () => hook.result.current.roomKey
  }
}
const sentKey = (): string =>
  agentJournalSubmissionKey(getStructuredAgentSessionPendingSends(SESSION).at(-1)!.clientMessageId)

describe('the room a send from this pane opens', () => {
  beforeEach(() => publishStructuredAgentSessionSends(SESSION, { entries: [] }))
  afterEach(() => {
    cleanup()
    clearNativeChatComposerDraftsForTests()
    vi.restoreAllMocks()
  })

  it('goes to the message sent here, even when another arrives first', async () => {
    const chat = pane(true)
    await chat.send('ours')
    chat.draw('elsewhere')
    expect(chat.roomKey()).toBeUndefined()
    chat.draw('elsewhere', sentKey())
    expect(chat.roomKey()).toBe(sentKey())
  })

  it.each([[[]], [['elsewhere']]])('waits any time for that message, after %j', async (first) => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000)
    const chat = pane(true)
    await chat.send('ours')
    now.mockReturnValue(60_000)
    chat.draw(...first)
    expect(chat.roomKey()).toBeUndefined()
    chat.draw(...first, sentKey())
    expect(chat.roomKey()).toBe(sentKey())
  })

  it.each([
    ['an option command', '/plan', true],
    ['a refused message', 'refused', false],
    ['a queued card', 'queued', 'queued']
  ] as const)('never goes to an outside question after %s', async (_name, text, admit) => {
    const chat = pane(admit)
    await chat.send(text)
    chat.draw('elsewhere')
    expect(chat.roomKey()).toBeUndefined()
  })

  it('goes to nothing sent into a running turn', async () => {
    const chat = pane(true)
    chat.hook.rerender({ slots: history, isWorking: true })
    await chat.send('steer')
    chat.draw(sentKey())
    expect(chat.roomKey()).toBeUndefined()
  })

  it('closes when the host refuses a message already drawn, and stays closed', async () => {
    const chat = pane(true)
    await chat.send('ours')
    chat.draw(sentKey())
    chat.draw('elsewhere')
    expect(chat.roomKey()).toBeUndefined()
  })
})
