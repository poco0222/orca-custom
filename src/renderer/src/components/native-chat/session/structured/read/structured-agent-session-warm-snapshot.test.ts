import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppState } from '@/store/types'
import type {
  AgentSessionHistoryPage,
  AgentSessionSubscribeEvent
} from '../../../../../../../shared/agent-session/agent-session-wire'
import type { AgentJournalRenderItem } from '../../../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionQueuedMessage } from '../../../../../../../shared/agent-session/requests/agent-session-queued-message-wire'
import { pendingStructuredSessionPrompts } from '../../../../../../../shared/agent-session/view/structured-agent-session-message-projection'
import type { RuntimeClientTarget } from '../../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  getSpeculativeStructuredAgentSessionReadOwner,
  getStructuredAgentSessionReadOwner
} from './structured-agent-session-read-owner'
import {
  findStructuredAgentSessionReadOwner,
  KEPT_RELEASED_READ_OWNERS,
  KEPT_WARM_WORKING_SET_READ_OWNERS,
  resetStructuredAgentSessionReadOwnersForTests,
  retireStructuredAgentSessionReadOwner
} from './structured-agent-session-read-owner-registry'
import type { startStructuredAgentSessionReadTransport } from './structured-agent-session-read-transport'

type TransportOptions = Parameters<typeof startStructuredAgentSessionReadTransport>[0]

const transports = vi.hoisted((): { latest: TransportOptions | null } => ({ latest: null }))

vi.mock('./structured-agent-session-read-transport', () => ({
  startStructuredAgentSessionReadTransport: (options: TransportOptions) => {
    transports.latest = options
    return { flush: () => {}, dispose: () => {}, captureHistoryReadGuard: () => () => false }
  }
}))

const TARGET: RuntimeClientTarget = { kind: 'local' }
const EFFECTS = {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: transport start only reads settings from AppState.
  getState: () => ({ settings: {} }) as AppState,
  subscribeRetryNow: () => () => {},
  showsReplyText: true
}
const ROWS = 100
const NEWEST = { epoch: 'epoch-1', sequence: ROWS }

function text(sequence: number): AgentJournalRenderItem {
  return {
    itemId: `item-${sequence}`,
    revision: 1,
    sequence,
    observedAt: sequence,
    body: {
      kind: 'message',
      role: 'assistant',
      blocks: [{ type: 'text', text: `row ${sequence}` }]
    }
  }
}

function approval(sequence: number): AgentJournalRenderItem {
  return {
    ...text(sequence),
    itemId: 'approval',
    body: {
      kind: 'approval',
      title: 'Run shell command',
      detail: 'git status',
      options: [{ id: 'allow', label: 'Allow' }],
      resolution: {
        state: 'pending',
        selectedOptionId: null,
        resolvedBy: null,
        resolvedAt: null
      }
    }
  }
}

const QUEUED: AgentSessionQueuedMessage = {
  messageId: 'queued-1',
  position: 1,
  state: 'waiting',
  body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'run after this turn' }] }
}
const QUEUE = {
  queuedMessages: [QUEUED],
  queuePause: { reason: 'stopped' as const },
  nextQueuedMessageId: null
}

/** Shows a chat whose reader then leaves; `promptAt` places its pending approval. */
function showThenLeave(sessionId: string, promptAt?: number): void {
  const items = Array.from({ length: ROWS }, (_, index) =>
    index + 1 === promptAt ? approval(index + 1) : text(index + 1)
  )
  const page: AgentSessionHistoryPage = {
    sessionId,
    epoch: 'epoch-1',
    fence: 1,
    direction: 'tail',
    items,
    removedItemIds: [],
    submissions: [],
    window: { oldest: { epoch: 'epoch-1', sequence: 1 }, newest: NEWEST, nextCursor: NEWEST },
    liveCursor: NEWEST,
    hasOlder: false,
    hasNewer: false,
    actionablePromptIds: promptAt === undefined ? [] : ['approval'],
    subagentRoster: [
      {
        itemId: 'spawn',
        sequence: 1,
        revision: 1,
        entry: { id: 'child', label: 'Reviewer', state: 'working' }
      }
    ]
  }
  const leave = getStructuredAgentSessionReadOwner(sessionId, TARGET).activate(EFFECTS)
  transports.latest?.applyEvent(
    { type: 'snapshot', sessionId, fence: 1, page, ...QUEUE },
    { opensSubscription: true }
  )
  leave()
}

function pushOutOfKeptSet(): void {
  for (let index = 0; index < KEPT_RELEASED_READ_OWNERS; index += 1) {
    showThenLeave(`other-${index}`)
  }
}

describe('warm snapshots of evicted readers', () => {
  afterEach(() => {
    transports.latest = null
    resetStructuredAgentSessionReadOwnersForTests()
  })

  it('reopens with its pending prompt and subagents, and the resumed stream brings queued messages back', () => {
    showThenLeave('chat', ROWS - 1)
    pushOutOfKeptSet()
    expect(findStructuredAgentSessionReadOwner('chat', TARGET)).toBeUndefined()

    const owner = getSpeculativeStructuredAgentSessionReadOwner('chat', TARGET)
    const warm = owner.getSnapshot()
    expect(warm.current).toBe(false)
    expect(warm.state.status).toBe('ready')
    expect(warm.state.items).toHaveLength(40)
    expect(warm.state.hasOlder).toBe(true)
    expect(
      pendingStructuredSessionPrompts({
        journalItems: warm.state.items,
        currentRequests: warm.state.currentRequests,
        actionablePromptIds: warm.state.actionablePromptIds
      }).map((item) => item.itemId)
    ).toEqual(['approval'])
    expect([...(warm.state.subagentRoster?.keys() ?? [])]).toEqual(['child'])
    // A queue that may have sent since must not be drawn from memory; absent means no claim yet.
    expect(warm.state.queuedMessages).toBeUndefined()

    const leave = owner.activate(EFFECTS)
    expect(transports.latest?.hydrate).toBeUndefined()
    expect(transports.latest?.getCursor()).toEqual(NEWEST)
    const caughtUp: AgentSessionSubscribeEvent = {
      type: 'batch',
      sessionId: 'chat',
      fence: 1,
      batch: { cursor: NEWEST, items: [], removedItemIds: [], submissions: [] },
      ...QUEUE
    }
    transports.latest?.applyEvent(caughtUp, { opensSubscription: true })
    leave()
    expect(owner.getSnapshot().state).toMatchObject({ ...QUEUE, status: 'ready' })
    expect(owner.getSnapshot().state.items).toHaveLength(40)
  })

  it('reads history again when an older host’s pending prompt lies outside the compact tail', () => {
    showThenLeave('deep-prompt', 5)
    pushOutOfKeptSet()
    const owner = getSpeculativeStructuredAgentSessionReadOwner('deep-prompt', TARGET)
    expect(owner.getSnapshot().state.epoch).toBeNull()
    owner.activate(EFFECTS)()
    expect(transports.latest?.hydrate).toBeTypeOf('function')
  })

  it('keeps sixteen recent chats and forgets one that was closed', () => {
    for (let index = 0; index < 20; index += 1) {
      showThenLeave(`chat-${index}`)
    }
    retireStructuredAgentSessionReadOwner('chat-10', TARGET)
    const warm = Array.from({ length: 20 }, (_, index) => index).filter(
      (index) =>
        getSpeculativeStructuredAgentSessionReadOwner(`chat-${index}`, TARGET).getSnapshot().state
          .epoch !== null
    )
    expect(KEPT_WARM_WORKING_SET_READ_OWNERS).toBe(16)
    expect(warm).toEqual([4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19])
  })
})
