import { useContext } from 'react'
import { cn } from '@/lib/class-names'
import type { NativeChatLiveLine } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import { NativeChatSwitchingAccountsLine } from '../../messages/reasoning/NativeChatSwitchingAccountsLine'
import { NativeChatTurnActivityLine } from '../../messages/reasoning/NativeChatTurnActivityLine'
import type { NativeChatTranscriptRowContext } from '../../messages/rows/NativeChatTranscriptRow'
import { NativeChatAwaitingInputRow } from '../../prompts/NativeChatAwaitingInputRow'
import { NativeChatInSubagentSheet } from '../../subagents/native-chat-subagent-sheet-context'
import type { NativeChatTurnFolding } from '../turns/use-native-chat-folding-turn'
import { useNativeChatOpenThoughtLeave } from '../turns/use-native-chat-open-thought-leave'
import type { NativeChatTranscriptSlot } from './native-chat-transcript-slots'

/** Whether the live line sits where the reply above it draws its actions once it ends. */
function holdsActionsPlace(last: NativeChatTranscriptSlot | undefined): boolean {
  return (
    last?.kind === 'message' &&
    last.drawsMessage &&
    last.receipt === undefined &&
    last.leaving === undefined &&
    last.activeTurnIsWorking &&
    last.trailingRun &&
    last.message.role === 'assistant' &&
    last.message.blocks.at(-1)?.type === 'text'
  )
}

/** The line under the transcript's rows: the live turn's activity, or what the chat waits on. */
export function NativeChatTranscriptTail({
  liveLine,
  fold,
  repeatsTurnBar,
  awaitingInput,
  last,
  context,
  switchingAgent
}: {
  liveLine: NativeChatLiveLine | null
  fold: NativeChatTurnFolding
  repeatsTurnBar: boolean
  awaitingInput: boolean
  /** The row right above. */
  last: NativeChatTranscriptSlot | undefined
  context: NativeChatTranscriptRowContext
  /** Names the agent an account switch is announced for; absent in a subagent's view. */
  switchingAgent: string | undefined
}): React.JSX.Element | null {
  // A subagent's sheet draws no reply actions.
  const inSheet = useContext(NativeChatInSubagentSheet)
  const { lineRef, spaceRef } = useNativeChatOpenThoughtLeave(liveLine !== null, fold)
  if (liveLine) {
    return (
      // Under a reply it takes the box of the actions that replace it (their mt-2 + h-5,
      // here gap-4 less 2), so the reply's end moves nothing. An open thought needs its room.
      <div
        ref={lineRef}
        className={cn(
          !inSheet &&
            holdsActionsPlace(last) &&
            (liveLine.reasoning ? '-mt-3' : '-mt-2 flex h-5 flex-col justify-center')
        )}
      >
        {repeatsTurnBar ? (
          // Holds the line's height, so its return moves nothing the reader is on.
          <div aria-hidden className="h-[1lh] min-h-6 text-sm leading-relaxed" />
        ) : (
          <NativeChatTurnActivityLine line={liveLine} context={context} />
        )}
      </div>
    )
  }
  if (awaitingInput) {
    return <NativeChatAwaitingInputRow subject={null} pending />
  }
  return (
    <>
      {/* No height but while an open thought's space closes; the margin takes back the column gap.
          Keyed, so the next live line never draws in this box. */}
      <div key="open-thought-space" ref={spaceRef} aria-hidden className="-mt-4 shrink-0" />
      {switchingAgent === undefined ? null : (
        <NativeChatSwitchingAccountsLine agent={switchingAgent} />
      )}
    </>
  )
}
