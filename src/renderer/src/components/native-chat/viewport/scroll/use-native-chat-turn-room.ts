import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { NativeChatTranscriptSlot } from '../../conversation/slots/native-chat-transcript-slots'
import { settleNativeChatTurnRoom, type NativeChatTurnRoom } from './native-chat-turn-room'
import { nextKeyedTranscriptState } from '../keyed-transcript-state'

const NO_ROOM: NativeChatTurnRoom = {}

/** At a press of Send: the call that opens a room for the message it brought, by that message's id. */
export type NativeChatExpectSend = () => (messageId: string) => void

/** A viewport of room under a question sent from this pane, so it rests at the top and the reply
 *  fills the space below without moving the view. Reopened history, queued and steered messages
 *  open none. */
export function useNativeChatTurnRoom({
  slots,
  isWorking,
  transcriptKey
}: {
  slots: readonly NativeChatTranscriptSlot[]
  isWorking: boolean
  transcriptKey: string
}): {
  roomKey: string | undefined
  expectSend: NativeChatExpectSend
} {
  const [held, setHeld] = useState<{ key: string | undefined; value: NativeChatTurnRoom }>({
    key: transcriptKey,
    value: NO_ROOM
  })
  const room = held.key === transcriptKey ? held.value : NO_ROOM
  const drawnRef = useRef({ isWorking, transcriptKey })
  // Before paint: the message and its room are first drawn together.
  useLayoutEffect(() => {
    drawnRef.current = { isWorking, transcriptKey }
    const next = settleNativeChatTurnRoom(room, slots)
    if (next !== room) {
      setHeld((current) => nextKeyedTranscriptState(current, transcriptKey, next))
    }
  }, [isWorking, room, slots, transcriptKey])
  const expectSend = useCallback<NativeChatExpectSend>(() => {
    // Sent into a running turn, it queues or steers.
    const opensTurn = !drawnRef.current.isWorking
    return (messageId) => {
      // The host can take the message after the pane moved to another chat.
      if (!opensTurn || drawnRef.current.transcriptKey !== transcriptKey) {
        return
      }
      setHeld((current) => ({
        key: transcriptKey,
        value: {
          opened: current.key === transcriptKey ? current.value.opened : undefined,
          expected: messageId
        }
      }))
    }
  }, [transcriptKey])
  return { roomKey: room.opened?.key, expectSend }
}
