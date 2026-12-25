import { describe, expect, it } from 'vitest'
import {
  createNativeChatRevealFront,
  type NativeChatRevealText
} from './native-chat-text-reveal-front'

const plain = (
  length: number,
  patch: Partial<NativeChatRevealText> = {}
): NativeChatRevealText => ({
  strides: Array.from<number>({ length }).fill(1),
  lineStarts: [],
  unfinished: { kind: 'character', length: 0 },
  ...patch
})

/** Runs frames until nothing is left or time is up; returns how many units had shown after each. */
function play(
  front: ReturnType<typeof createNativeChatRevealFront>,
  seconds: number,
  { from = 0, finished = false } = {}
): number[] {
  const shown: number[] = []
  let count = 0
  for (let frame = 1; frame <= seconds * 60; frame++) {
    count += front.advance(from + frame / 60, 1 / 60, finished).length
    shown.push(count)
  }
  return shown
}

describe('the reveal front', () => {
  it('shows a small packet over several frames, and all of it', () => {
    const front = createNativeChatRevealFront()
    expect(front.receive(plain(20), 0)).toBe(0)
    const shown = play(front, 1)
    expect(shown[0]).toBeLessThan(5)
    expect(Math.max(...shown.map((count, frame) => count - (shown[frame - 1] ?? 0)))).toBeLessThan(
      5
    )
    expect(shown.at(-1)).toBe(20)
  })

  it('never leaves more hidden than a few lines, however much arrives', () => {
    expect(createNativeChatRevealFront().receive(plain(5000), 0)).toBeGreaterThanOrEqual(4760)
    // One character a line: 100 short lines would hide a whole screen.
    const lineStarts = Array.from({ length: 100 }, (_, line) => line)
    expect(createNativeChatRevealFront().receive(plain(100, { lineStarts }), 0)).toBe(92)
  })

  it('holds an unfinished word until more comes, it waits too long, or the reply ends', () => {
    const text = plain(20, { unfinished: { kind: 'word', length: 6 } })
    const waiting = createNativeChatRevealFront()
    waiting.receive(text, 0)
    expect(play(waiting, 0.85).at(-1)).toBe(14)
    expect(play(waiting, 0.6, { from: 0.85 }).at(-1)).toBe(6)
    const ended = createNativeChatRevealFront()
    ended.receive(text, 0)
    expect(play(ended, 0.5, { finished: true }).at(-1)).toBe(20)
  })

  it('shows the units of one grapheme in the same frame', () => {
    const front = createNativeChatRevealFront()
    front.receive(plain(0, { strides: [1, 1, 1, 0, 0, 0, 1, 1] }), 0)
    const shown = play(front, 1)
    expect(shown).not.toContain(3)
    expect(shown).not.toContain(4)
    expect(shown).not.toContain(5)
    expect(shown.at(-1)).toBe(8)
  })
})
