import { useMemo } from 'react'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import { isNativeChatRowInLiveWorkingTurn } from '../../../../../../shared/native-chat/transcript/turns/native-chat-live-turn-membership'
import {
  nativeChatLiveStep,
  type NativeChatLiveStep
} from '../../messages/reasoning/companion/orb/native-chat-activity-look'
import type { useNativeChatShownRows } from './use-native-chat-shown-rows'

const NO_ROWS: readonly NativeChatMessage[] = []

/** What the live turn is doing, read from the saved rows so a streamed frame reads none. */
export function useNativeChatLiveStep(
  drawsLine: boolean,
  input: ReturnType<typeof useNativeChatShownRows> & {
    liveTurnKey: string | undefined
    unresolvedRowIds?: ReadonlySet<string>
    inSubagent: boolean
  }
): NativeChatLiveStep | null {
  const { messages, structureMessages, turnKeys, liveTurnKey, unresolvedRowIds, inSubagent } = input
  const rows = drawsLine ? (structureMessages ?? messages) : NO_ROWS
  return useMemo(
    () =>
      nativeChatLiveStep(
        rows,
        (index) =>
          isNativeChatRowInLiveWorkingTurn(
            turnKeys[index],
            liveTurnKey,
            true,
            unresolvedRowIds?.has(rows[index]!.id)
          ),
        inSubagent
      ),
    [rows, turnKeys, liveTurnKey, unresolvedRowIds, inSubagent]
  )
}
