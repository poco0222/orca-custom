import type { NativeChatTranscriptSlotsInput } from './native-chat-transcript-input'
import type {
  NativeChatMessageSlot,
  NativeChatTranscriptSlot
} from './native-chat-transcript-slots'

/** What of a row in a turn that just settled still draws while it goes: in a quiet turn the row or
 *  only its bar, else a row its fold hides. A row that also holds turn chrome stays for it, so its
 *  own part folds at once. */
export function nativeChatRowLeaving(
  input: Pick<NativeChatTranscriptSlotsInput, 'unfoldBotUpdates' | 'foldingTurnKey'>,
  quietLeaving: { rows: ReadonlySet<number>; turns: ReadonlySet<string> },
  row: {
    index: number
    turnKey: string | undefined
    /** Its fold hides it, and it drew while the turn worked. */
    hides: boolean
    /** Its bar, diff or pull requests. */
    chrome: unknown
    status: unknown
  }
): NativeChatMessageSlot['leaving'] {
  if (!input.unfoldBotUpdates && quietLeaving.rows.has(row.index)) {
    return 'row'
  }
  if (row.turnKey === undefined) {
    return undefined
  }
  if (row.status && quietLeaving.turns.has(row.turnKey)) {
    return 'bar'
  }
  return row.hides && row.turnKey === input.foldingTurnKey && !row.chrome ? 'fold' : undefined
}

/** Whether a turn still draws its work: running, opened, or closing as it folds. */
export function nativeChatTurnShowsWork(
  input: Pick<NativeChatTranscriptSlotsInput, 'expandedTurnKeys' | 'foldingTurnKey'>,
  settledTurnKeys: ReadonlySet<string>
): (turnKey: string) => boolean {
  return (turnKey) =>
    !settledTurnKeys.has(turnKey) ||
    input.expandedTurnKeys.has(turnKey) ||
    turnKey === input.foldingTurnKey
}

/** Remembers which rows a working turn last drew, for the fold that follows. A folding turn was
 *  watched working in the chat now shown, so the rows noted last are its own, never another chat's. */
export function createNativeChatFoldingRows(): {
  of: (foldingTurnKey: string | undefined) => ReadonlySet<string> | undefined
  note: (
    input: Pick<NativeChatTranscriptSlotsInput, 'isWorking' | 'lifecycleWorking' | 'liveTurnKey'>,
    slots: readonly NativeChatTranscriptSlot[]
  ) => void
} {
  let live: { turnKey: string; slots: readonly NativeChatTranscriptSlot[] } | undefined
  // Held on its own: the next turn may start working while this one still folds.
  let folding: { turnKey: string; ids: ReadonlySet<string> } | undefined
  return {
    of(turnKey) {
      if (turnKey === undefined) {
        folding = undefined
      } else if (folding?.turnKey !== turnKey) {
        const drawn = live?.turnKey === turnKey ? live.slots : []
        folding = {
          turnKey,
          ids: new Set(
            drawn.flatMap((slot) =>
              slot.kind === 'message' && slot.drawsMessage
                ? (slot.workRun ?? [slot.message]).map((message) => message.id)
                : []
            )
          )
        }
      }
      return folding?.ids
    },
    note({ isWorking, lifecycleWorking, liveTurnKey }, slots) {
      if ((isWorking || lifecycleWorking) && liveTurnKey !== undefined) {
        live = { turnKey: liveTurnKey, slots }
      }
    }
  }
}
