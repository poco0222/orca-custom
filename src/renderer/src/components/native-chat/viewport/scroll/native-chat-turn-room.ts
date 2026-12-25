import type { CSSProperties } from 'react'
import type {
  NativeChatMessageSlot,
  NativeChatTranscriptSlot
} from '../../conversation/slots/native-chat-transcript-slots'
import { nativeChatSlotKey } from '../../conversation/slots/native-chat-transcript-slot-selection'

/** Above a new question, and the transcript's own space above its first row. */
const NATIVE_CHAT_TURN_ROOM_INSET_PX = 40
/** A least height, so the reply fills it and then grows past it without a jump. */
export function nativeChatTurnRoomStyle(roomTop: number | undefined): CSSProperties | undefined {
  return roomTop === undefined
    ? undefined
    : { minHeight: `calc(100% + ${Math.max(0, roomTop - NATIVE_CHAT_TURN_ROOM_INSET_PX)}px)` }
}

export type NativeChatTurnRoom = {
  /** The message the room holds at the top, the reader's last one before it, and its words. */
  opened?: { key: string; before: string | undefined; words: string }
  /** The id of a message sent here that has not drawn; the room under the last one stays until then. */
  expected?: string
}

function isReaderMessage(
  slot: NativeChatTranscriptSlot | undefined
): slot is NativeChatMessageSlot {
  return (
    slot?.kind === 'message' &&
    slot.message.role === 'user' &&
    slot.message.from === undefined &&
    slot.message.orcaNotice === undefined &&
    slot.message.automationRun === undefined &&
    slot.message.unsent !== true
  )
}

function wordsOf(slot: NativeChatMessageSlot): string {
  return slot.message.blocks
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join(' ')
    .replaceAll(/\s+/g, ' ')
    .trim()
}

/** The saved row that replaced an echo: the first message after the one before it, saying the same.
 *  A terminal can save two sends as one row, so either may hold the other. */
function savedMessage(
  slots: readonly NativeChatTranscriptSlot[],
  { before, words }: NonNullable<NativeChatTurnRoom['opened']>
): string | undefined {
  const from = slots.findLastIndex((slot) => nativeChatSlotKey(slot) === before)
  const slot =
    before !== undefined && from === -1
      ? slots.findLast(isReaderMessage)
      : slots.slice(from + 1).find(isReaderMessage)
  const saved = slot && wordsOf(slot)
  return slot && saved !== undefined && (saved.includes(words) || words.includes(saved))
    ? nativeChatSlotKey(slot)
    : undefined
}

/** Where the room stands after the drawn rows changed; the same object while nothing moved it. */
export function settleNativeChatTurnRoom(
  room: NativeChatTurnRoom,
  slots: readonly NativeChatTranscriptSlot[]
): NativeChatTurnRoom {
  const { expected, opened } = room
  if (expected !== undefined) {
    const at = slots.findLastIndex((slot) => isReaderMessage(slot) && slot.message.id === expected)
    const slot = slots[at]
    if (isReaderMessage(slot)) {
      const before = slots.slice(0, at).findLast(isReaderMessage)
      return {
        opened: {
          key: nativeChatSlotKey(slot),
          before: before && nativeChatSlotKey(before),
          words: wordsOf(slot)
        }
      }
    }
  }
  if (!opened) {
    return room
  }
  const drawn = slots.findLast((slot) => nativeChatSlotKey(slot) === opened.key)
  if (drawn) {
    // Refused by the host, a message stays where it was, marked unsent: no answer will fill the room.
    return isReaderMessage(drawn) ? room : { expected }
  }
  const key = savedMessage(slots, opened)
  return key === undefined ? { expected } : { expected, opened: { ...opened, key } }
}
