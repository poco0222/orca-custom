import { useCallback, useRef, useState, type RefObject } from 'react'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import type { NativeChatTurnStatus } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'

export type NativeChatTurnFolding = {
  /** The transcript shown, while what settles in it may close with motion. Undefined with it hidden,
   *  behind the host or in reduced motion; a change drops whatever was closing. */
  motionKey: string | undefined
  turnKey: string | undefined
  /** Another turn already works while this one closes. */
  nextTurnLive: boolean
  end: () => void
  /** The closing rows take their space from above the reader, whose place is below them. */
  holdsBelowRef: RefObject<boolean>
}

type FoldTurns = {
  motionKey: string | undefined
  watched: string | undefined
  folding: string | undefined
}

/** The turn that just settled while this chat showed it working: its folding rows draw until they
 *  have closed. Found during render, so those rows never unmount in between. */
export function useNativeChatFoldingTurn(
  liveTurnKey: string | undefined,
  working: boolean,
  { completedByTurn }: { completedByTurn: Readonly<Record<string, NativeChatTurnStatus>> },
  /** Undefined until this chat shows what the host holds now: a turn that settled meanwhile was
   *  not watched, though its last state may still draw first. */
  shownKey: string | undefined
): NativeChatTurnFolding {
  const holdsBelowRef = useRef(false)
  const reduceMotion = usePrefersReducedMotion()
  const motionKey = reduceMotion ? undefined : shownKey
  const unwatched: FoldTurns = { motionKey, watched: undefined, folding: undefined }
  const [heldTurns, setTurns] = useState(unwatched)
  const turns = heldTurns.motionKey === motionKey ? heldTurns : unwatched
  const live = working && motionKey !== undefined ? liveTurnKey : undefined
  const settled =
    turns.watched !== undefined &&
    turns.watched !== live &&
    completedByTurn[turns.watched]?.workedSeconds != null
  const watched = live ?? (settled ? undefined : turns.watched)
  const folding = settled ? turns.watched : turns.folding
  if (turns !== heldTurns || watched !== turns.watched || folding !== turns.folding) {
    setTurns({ motionKey, watched, folding })
  }
  const end = useCallback(() => setTurns((current) => ({ ...current, folding: undefined })), [])
  const nextTurnLive = folding !== undefined && live !== undefined && live !== folding
  return { motionKey, turnKey: folding, nextTurnLive, end, holdsBelowRef }
}
