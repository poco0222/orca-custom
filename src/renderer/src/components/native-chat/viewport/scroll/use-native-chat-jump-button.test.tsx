// @vitest-environment happy-dom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { AgentJournalTurnLifecycle } from '../../../../../../shared/agent-session/journal/agent-journal-turn-lifecycle'
import type { AgentJournalRenderItem } from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import { selectStructuredAgentSettledTurns } from '../../../../../../shared/agent-session/view/structured-agent-session-turn-timing'
import { useNativeChatTurnStatus } from '../../conversation/turns/use-native-chat-turn-status'
import { useNativeChatJumpButton, type NativeChatJumpStatus } from './use-native-chat-jump-button'

afterEach(cleanup)

const PROMPT = 'prompt'

/** The turn's record as the host journals it, under the message that opened it. */
function turnRecord(turn: Partial<AgentJournalTurnLifecycle>): AgentJournalRenderItem[] {
  return [
    {
      itemId: PROMPT,
      revision: 1,
      sequence: 1,
      observedAt: 10_000,
      body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'Ask' }] }
    },
    {
      itemId: 'turn-item',
      revision: 1,
      sequence: 2,
      observedAt: 20_000,
      body: {
        kind: 'turn',
        turnId: 'turn-1',
        state: 'completed',
        userItemId: PROMPT,
        ...turn
      }
    }
  ]
}

/** What the pill says once a reader who scrolled away during the turn sees it settle. */
function wordsAfter(items: AgentJournalRenderItem[]): NativeChatJumpStatus | undefined {
  const { result, rerender } = renderHook(
    ({ isWorking }: { isWorking: boolean }) => {
      const { completedByTurn } = useNativeChatTurnStatus({
        turnKeys: [PROMPT],
        liveTurnKey: PROMPT,
        isWorking,
        workingStartedAt: 10_000,
        settledTurns: isWorking ? undefined : selectStructuredAgentSettledTurns(items)
      })
      return useNativeChatJumpButton({
        scrollRef: { current: null },
        jumpToLatest: () => {},
        shown: true,
        isWorking,
        waitsOnReader: false,
        liveTurnKey: PROMPT,
        completedByTurn,
        transcriptKey: 'chat'
      })
    },
    { initialProps: { isWorking: true } }
  )
  expect(result.current.jumpStatus).toBe('writing')
  rerender({ isWorking: false })
  expect(result.current.showJump).toBe(true)
  return result.current.jumpStatus
}

const timed = { startedAt: 10_000, completedAt: 20_000 }

describe('what Jump to latest says about a turn that settled', () => {
  it.each([
    ['a success', { ...timed, outcome: 'success' as const }, 'done'],
    ['a cancellation', { ...timed, outcome: 'cancellation' as const }, 'stopped'],
    ['an interruption', { ...timed, state: 'interrupted' as const }, 'stopped'],
    ['an interruption with no times', { state: 'interrupted' as const }, undefined],
    ['a lost turn', { startedAt: 10_000, state: 'unverifiable' as const }, undefined],
    ['a lost turn with no times', { state: 'unverifiable' as const }, undefined],
    ['an end with no recorded outcome', timed, undefined]
  ])('%s', (_name, turn, words) => {
    expect(wordsAfter(turnRecord(turn))).toBe(words)
  })

  it('no record at all', () => {
    expect(wordsAfter([])).toBeUndefined()
  })
})
