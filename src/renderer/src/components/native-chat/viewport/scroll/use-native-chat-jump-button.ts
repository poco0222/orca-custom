import { useCallback, useState, type RefObject } from 'react'
import type { NativeChatTurnStatus } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'

/** What the turn a reader scrolled away from is doing, said on the way back to it. */
export type NativeChatJumpStatus = 'writing' | 'done' | 'stopped'

/** Undefined where nothing recorded how the turn ended: a lost turn never reads as finished. */
function settledStatus(turn: NativeChatTurnStatus | undefined): NativeChatJumpStatus | undefined {
  switch (turn?.verdict) {
    case 'cancellation':
    case 'superseded':
    case 'interruption':
    case 'failure':
      return 'stopped'
    case 'success':
      return 'done'
    case 'unconfirmed':
    case undefined:
      return undefined
  }
}

function useNativeChatJumpStatus({
  shown,
  isWorking,
  waitsOnReader,
  liveTurnKey,
  completedByTurn,
  transcriptKey
}: {
  shown: boolean
  isWorking: boolean
  /** A prompt holds the turn: nothing is being written. */
  waitsOnReader: boolean
  liveTurnKey: string | undefined
  completedByTurn: Readonly<Record<string, NativeChatTurnStatus>>
  transcriptKey: string
}): NativeChatJumpStatus | undefined {
  const [missed, setMissed] = useState<{ transcriptKey: string; turnKey?: string } | null>(null)
  const kept = shown && missed?.transcriptKey === transcriptKey ? missed : null
  const next =
    shown && isWorking && (kept === null || kept.turnKey !== liveTurnKey)
      ? { transcriptKey, turnKey: liveTurnKey }
      : kept
  if (next !== missed) {
    setMissed(next)
  }
  if (next === null || waitsOnReader) {
    return undefined
  }
  return isWorking
    ? 'writing'
    : settledStatus(next.turnKey === undefined ? undefined : completedByTurn[next.turnKey])
}

/** Jump to latest: whether it shows, what it says and what pressing it does. */
export function useNativeChatJumpButton({
  scrollRef,
  jumpToLatest,
  ...turn
}: Parameters<typeof useNativeChatJumpStatus>[0] & {
  scrollRef: RefObject<HTMLElement | null>
  jumpToLatest: () => void
}): { showJump: boolean; jumpStatus: NativeChatJumpStatus | undefined; onJump: () => void } {
  const jumpStatus = useNativeChatJumpStatus(turn)
  const onJump = useCallback(() => {
    // The button goes inert as it hides; a keyboard reader's focus stays in the transcript.
    if (document.activeElement?.hasAttribute('data-native-chat-jump-latest')) {
      scrollRef.current?.focus({ preventScroll: true })
    }
    jumpToLatest()
  }, [jumpToLatest, scrollRef])
  return { showJump: turn.shown, jumpStatus, onJump }
}
