// The front that shows laid-out text a character at a time. It follows the text's own arrival
// speed, so an uneven stream reads as steady writing. Times are in seconds.

import { isSpacelessScriptChar } from './native-chat-text-reveal'

/** How far behind the arriving text the front keeps: further when the text comes in bursts. */
const CUSHION_S = { least: 0.1, most: 0.22 }
const ARRIVAL_WINDOW_S = 1.5
const PACE = { least: 24, most: 400 }
const TYPICAL_HEAP = 60
const TYPICAL_GAP_S = 0.2

/** Laid-out text not shown yet takes up room, so it is kept to a few lines. */
const MAX_HIDDEN_STRIDES = 240
const MAX_HIDDEN_LINES = 8

/** The last word may still grow and wrap to the next line, and closing punctuation can pull the
 *  last character with it. Both wait this long for what follows. */
const HELD_WORD_S = 0.9
const HELD_CHARACTER_S = 0.25
const MAX_HELD_WORD = 24

export const NATIVE_CHAT_REVEAL_BLOCK_PAUSE = 3

/** How long the front spends on a character: a spaceless one is a full step and a letter about
 *  half, so both scripts read at one speed; punctuation lingers a little. */
export function nativeChatRevealStride(char: string): number {
  if (/[。！？：]/.test(char)) {
    return 2.4
  }
  if (/[，、；]/.test(char)) {
    return 1.6
  }
  return isSpacelessScriptChar(char) ? 1 : 0.55
}

export type NativeChatRevealText = {
  /** The stride of each hidden unit; 0 shows it together with the one before it. */
  strides: readonly number[]
  /** Hidden units that start a line of their own. */
  lineStarts: readonly number[]
  /** Units at the end that may still move to another line: an unfinished word, else a character. */
  unfinished: { kind: 'word' | 'character'; length: number }
}

export type NativeChatRevealFront = {
  /** Takes the hidden text as it is now. Returns how many units to show at once, so that no more
   *  than a few lines stay hidden. */
  receive: (text: NativeChatRevealText, now: number) => number
  /** Moves on by one frame. Returns when each newly shown unit appeared. */
  advance: (now: number, elapsed: number, finished: boolean) => number[]
}

export function createNativeChatRevealFront(): NativeChatRevealFront {
  let hidden: NativeChatRevealText = {
    strides: [],
    lineStarts: [],
    unfinished: { kind: 'character', length: 0 }
  }
  /** Where each hidden unit ends, in strides. */
  let ends: number[] = []
  let shown = 0
  let position = 0
  let speed = 0
  let heap = TYPICAL_HEAP
  let gap = TYPICAL_GAP_S
  let arrivedAt: number | undefined

  const left = (): number => Math.max(0, (ends.at(-1) ?? 0) - position)

  const noteArrival = (strides: number, now: number): void => {
    const since = Math.min(1, arrivedAt === undefined ? 0.05 : now - arrivedAt)
    const share = 1 - Math.exp(-since / ARRIVAL_WINDOW_S)
    arrivedAt = now
    gap = Math.max(since, gap * (1 - share))
    heap = heap * (1 - share) + strides
  }

  /** How many units may be shown now. */
  const limit = (now: number, finished: boolean): number => {
    const { strides, unfinished } = hidden
    const waited = now - (arrivedAt ?? now)
    const patience = unfinished.kind === 'word' ? HELD_WORD_S : HELD_CHARACTER_S
    if (finished || waited > patience) {
      return ends.length
    }
    let end = Math.max(shown, ends.length - Math.min(unfinished.length, MAX_HELD_WORD))
    while (end > shown && end < ends.length && strides[end] === 0) {
      end -= 1
    }
    return end
  }

  return {
    receive: (text, now) => {
      const before = left()
      const carried = position - (ends[shown - 1] ?? 0)
      hidden = text
      let total = 0
      ends = text.strides.map((stride) => (total += stride))
      shown = 0
      position = Math.min(Math.max(0, carried), ends[0] ?? 0)
      const grown = left() - before
      if (grown > 0) {
        noteArrival(grown, now)
      }
      const tooFar =
        total > MAX_HIDDEN_STRIDES
          ? ends.findIndex((end) => total - end <= MAX_HIDDEN_STRIDES) + 1
          : 0
      let caughtUp = Math.max(tooFar, text.lineStarts.at(-MAX_HIDDEN_LINES) ?? 0)
      while (caughtUp > 0 && caughtUp < ends.length && text.strides[caughtUp] === 0) {
        caughtUp += 1
      }
      if (caughtUp > 0) {
        shown = caughtUp
        position = ends[caughtUp - 1]!
      }
      return caughtUp
    },
    advance: (now, elapsed, finished) => {
      const end = limit(now, finished)
      const goal = end > 0 ? ends[end - 1]! : 0
      const distance = goal - position
      const appeared: number[] = []
      if (distance > 0) {
        const pace = Math.min(PACE.most, Math.max(PACE.least, heap / ARRIVAL_WINDOW_S))
        const cushion = pace * Math.min(CUSHION_S.most, Math.max(CUSHION_S.least, gap * 0.6))
        // About the arrival speed: faster with more waiting, easing off instead of stopping short.
        const steady = pace * (0.4 + 0.6 * (distance / cushion))
        const eased = steady * Math.min(1, distance / (cushion * 0.35) + 0.12)
        const wanted = finished ? Math.max(eased, distance / 0.09, 120) : eased
        speed += (wanted - speed) * (1 - Math.exp(-elapsed / (finished ? 0.05 : 0.1)))
        const from = position
        position = Math.min(goal, from + speed * elapsed)
        while (shown < end && ends[shown]! <= position + 1e-6) {
          const reached = (ends[shown]! - from) / Math.max(1e-6, position - from)
          appeared.push(now - elapsed * (1 - Math.min(1, Math.max(0, reached))))
          shown += 1
        }
      } else {
        speed *= Math.exp(-elapsed / 0.1)
        // Units that take no time are not left behind the front.
        while (shown < end) {
          appeared.push(now)
          shown += 1
        }
      }
      return appeared
    }
  }
}
