import { useContext, useRef, useState } from 'react'
import type { NativeChatLiveLine } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import { describeNativeChatActiveTurnLabel } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { NativeChatSwitchingAccountsLine } from '../../messages/reasoning/NativeChatSwitchingAccountsLine'
import { NativeChatTurnActivityLine } from '../../messages/reasoning/NativeChatTurnActivityLine'
import { NativeChatCompanion } from '../../messages/reasoning/companion/NativeChatCompanion'
import type { NativeChatTranscriptRowContext } from '../../messages/rows/NativeChatTranscriptRow'
import { NativeChatAwaitingInputRow } from '../../prompts/NativeChatAwaitingInputRow'
import { NativeChatInSubagentSheet } from '../../subagents/native-chat-subagent-sheet-context'
import type { NativeChatTurnFolding } from '../turns/use-native-chat-folding-turn'
import { useNativeChatOpenThoughtLeave } from '../turns/use-native-chat-open-thought-leave'
import { nativeChatSlotEndsOnBar } from './native-chat-activity-row-joins'
import type { NativeChatTranscriptTailRow } from './native-chat-transcript-tail-row'
import type { NativeChatTranscriptSlot } from './native-chat-transcript-slots'
import { nativeChatSlotKey } from './native-chat-transcript-slot-selection'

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

/** Pulls the live line to where the turn's next step will draw, so that step takes its place unmoved. */
function stepPlaceClass(
  last: NativeChatTranscriptSlot | undefined,
  timedRows: NativeChatTranscriptRowContext['timedRows']
): string | undefined {
  if (last?.kind !== 'message' || (timedRows?.get(last.message.id)?.length ?? 0) > 0) {
    return undefined
  }
  if (last.step && last.activeTurnIsWorking) {
    return '-mt-4'
  }
  return nativeChatSlotEndsOnBar(last) && last.status?.workedSeconds == null ? '-mt-2' : undefined
}

/** The line under the transcript's rows: the live turn's activity, or what the chat waits on. */
export function NativeChatTranscriptTail({
  liveLine,
  tail,
  fold,
  repeatsTurnBar,
  last,
  context,
  switchingAgent
}: {
  liveLine: NativeChatLiveLine | null
  tail: NativeChatTranscriptTailRow
  fold: NativeChatTurnFolding
  repeatsTurnBar: boolean
  /** The row right above. */
  last: NativeChatTranscriptSlot | undefined
  context: NativeChatTranscriptRowContext
  /** Names the agent an account switch is announced for; absent in a subagent's view. */
  switchingAgent: string | undefined
}): React.JSX.Element {
  // A subagent's sheet draws no reply actions.
  const inSheet = useContext(NativeChatInSubagentSheet)
  const { lineRef, spaceRef } = useNativeChatOpenThoughtLeave(liveLine !== null, fold)
  const slotRef = useRef<HTMLSpanElement | null>(null)
  const [place, setPlace] = useState<'tail' | 'tool'>('tail')
  const label = liveLine ? describeNativeChatActiveTurnLabel(liveLine) : null
  // A running tool's row says what goes on better than a plain Working under it.
  const repeatsTool = place === 'tool' && label?.source === 'status' && label.key === 'working'
  const inActionsPlace = !inSheet && holdsActionsPlace(last)
  const className = inActionsPlace
    ? liveLine?.reasoning
      ? '-mt-3'
      : '-mt-2 flex h-5 flex-col justify-center'
    : stepPlaceClass(last, context.timedRows)
  return (
    <>
      {liveLine ? (
        // Under a reply it takes the box of the actions that replace it (their mt-2 + h-5,
        // here gap-4 less 2), so the reply's end moves nothing. An open thought needs its room.
        <div key="live-line" ref={lineRef} className={className}>
          <NativeChatTurnActivityLine
            line={liveLine}
            context={context}
            quiet={repeatsTurnBar || repeatsTool}
            mark={<span ref={slotRef} className="size-4" />}
          />
        </div>
      ) : tail.tailRow === 'awaiting-input' ? (
        <NativeChatAwaitingInputRow key="awaiting-input" subject={null} pending />
      ) : (
        <>
          {/* No height but while an open thought's space closes; the margin takes back the column gap.
              Keyed, so the next live line never draws in this box. */}
          <div key="open-thought-space" ref={spaceRef} aria-hidden className="-mt-4 shrink-0" />
          {switchingAgent === undefined ? null : (
            <NativeChatSwitchingAccountsLine agent={switchingAgent} />
          )}
        </>
      )}
      <NativeChatCompanion
        key="companion"
        line={liveLine}
        step={tail.liveStep}
        tailSlotRef={slotRef}
        rowsKey={rowsKey(last, className)}
        onPlace={setPlace}
      />
    </>
  )
}

/** Holds while a reply only grows; its height reaches the orb through layout. */
function rowsKey(
  last: NativeChatTranscriptSlot | undefined,
  className: string | undefined
): string {
  return last
    ? [
        nativeChatSlotKey(last),
        last.kind === 'message' ? last.message.blocks.length : 0,
        last.kind === 'message' && last.trailingRun,
        className
      ].join(':')
    : ''
}
