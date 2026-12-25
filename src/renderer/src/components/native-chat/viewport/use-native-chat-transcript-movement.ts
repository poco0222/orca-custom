import type { CSSProperties } from 'react'
import { nativeChatSlotIndexOf } from '../conversation/slots/native-chat-transcript-slot-selection'
import { nativeChatTurnRoomStyle } from './scroll/native-chat-turn-room'
import type {
  NativeChatTranscriptScroll,
  NativeChatTranscriptScrollOptions
} from './scroll/native-chat-transcript-scroll-types'
import { useNativeChatTranscriptScroll } from './scroll/use-native-chat-transcript-scroll'
import {
  useNativeChatTurnRoom,
  type NativeChatExpectSend
} from './scroll/use-native-chat-turn-room'
import type { NativeChatTranscriptWindow } from './virtualization/native-chat-transcript-window-types'
import { useNativeChatTranscriptWindow } from './virtualization/use-native-chat-transcript-window'

/** The windowed rows, the room under a question just sent, and the policy that moves the view. */
export function useNativeChatTranscriptMovement({
  contentRef,
  isWorking,
  showsTailRow,
  onLeaveEnd,
  onReturnToEnd,
  transcriptKey,
  ...rows
}: Omit<Parameters<typeof useNativeChatTranscriptWindow>[0], 'roomIndex' | 'transcriptKey'> &
  Pick<
    NativeChatTranscriptScrollOptions,
    'contentRef' | 'isWorking' | 'showsTailRow' | 'onLeaveEnd' | 'onReturnToEnd'
  > & { transcriptKey: string }): {
  transcriptWindow: NativeChatTranscriptWindow
  transcriptScroll: NativeChatTranscriptScroll
  roomStyle: CSSProperties | undefined
  expectSend: NativeChatExpectSend
} {
  const { scrollRef, slots, isVisible } = rows
  const { roomKey, expectSend } = useNativeChatTurnRoom({ slots, isWorking, transcriptKey })
  const transcriptWindow = useNativeChatTranscriptWindow({
    ...rows,
    roomIndex: nativeChatSlotIndexOf(slots, roomKey),
    transcriptKey
  })
  const transcriptScroll = useNativeChatTranscriptScroll({
    scrollRef,
    contentRef,
    itemCount: slots.length,
    isWorking,
    showsTailRow,
    isVisible,
    alignToViewportTop: transcriptWindow.alignToViewportTop,
    isAlignPending: transcriptWindow.isAlignPending,
    scrollToEnd: transcriptWindow.scrollToEnd,
    writeFollowOffset: transcriptWindow.writeFollowOffset,
    restoreScrollOffset: transcriptWindow.restoreScrollOffset,
    consumeProgrammaticScroll: transcriptWindow.consumeProgrammaticScroll,
    takePendingApplicationGeometry: transcriptWindow.takePendingApplicationGeometry,
    reconcileReaderScroll: transcriptWindow.reconcileReaderScroll,
    onLeaveEnd,
    onReturnToEnd,
    transcriptKey
  })
  return {
    transcriptWindow,
    transcriptScroll,
    roomStyle: nativeChatTurnRoomStyle(transcriptWindow.roomTop),
    expectSend
  }
}
