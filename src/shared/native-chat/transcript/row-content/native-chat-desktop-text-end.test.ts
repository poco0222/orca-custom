import { expect, it } from 'vitest'
import { desktopNativeChatTextEnd } from './native-chat-desktop-text-end'
import { advanceNativeChatText, arriveNativeChatText } from './native-chat-text-reveal'

const DEADLINE_MS = 350
const EMPTY = { source: '', shown: 0, arrivals: [] }

/** Every length drawn, in order, on a 10 ms clock for chunks that arrive 40 ms apart. */
function drawnLengths(chunks: string[]): number[] {
  let reveal: Parameters<typeof advanceNativeChatText>[0] = EMPTY
  const lengths: number[] = []
  const lastAt = (chunks.length - 1) * 40
  for (let now = 0; now <= lastAt + DEADLINE_MS; now += 10) {
    if (now % 40 === 0 && now <= lastAt) {
      reveal = arriveNativeChatText(reveal, reveal.source + chunks[now / 40]!, now)
    }
    reveal = advanceNativeChatText(reveal, now, undefined, desktopNativeChatTextEnd)
    lengths.push(reveal.shown)
    // Text is never later than its deadline.
    const due = chunks.slice(0, Math.floor((now - DEADLINE_MS) / 40) + 1).join('')
    if (now >= DEADLINE_MS) {
      expect(reveal.shown).toBeGreaterThanOrEqual(due.length)
    }
  }
  expect(lengths).toEqual([...lengths].sort((a, b) => a - b))
  expect(lengths.at(-1)).toBe(chunks.join('').length)
  return lengths
}

it('draws a Chinese character on the first step and still holds a partial English word', () => {
  const firstStep = (text: string): number =>
    advanceNativeChatText(
      arriveNativeChatText(EMPTY, text, 0),
      16,
      undefined,
      desktopNativeChatTextEnd
    ).shown
  expect(firstStep('好')).toBe(1)
  expect(firstStep('可以')).toBe(1)
  expect(firstStep('hel')).toBe(0)
})

it('never cuts inside a character it has received, wherever chunks split it', () => {
  const text = '看❤️和1️⃣与👩‍❤️‍👨、か\u3099é𠮷🇨🇳好'
  const boundaries = (received: string): Set<number> =>
    new Set(
      Array.from(new Intl.Segmenter('und').segment(received), ({ index }) => index).concat(
        received.length
      )
    )
  expect(drawnLengths([text]).filter((length) => !boundaries(text).has(length))).toEqual([])
  // Split into code units, a character is only ever as short as what has arrived of it.
  let reveal: Parameters<typeof advanceNativeChatText>[0] = EMPTY
  for (let at = 0; at < text.length + 4; at++) {
    const now = at * 100
    reveal = arriveNativeChatText(reveal, text.slice(0, at + 1), now)
    reveal = advanceNativeChatText(reveal, now, undefined, desktopNativeChatTextEnd)
    expect(boundaries(reveal.source)).toContain(reveal.shown)
  }
})

it('never ends on inline marks while the Chinese character after them has arrived', () => {
  const text = '这是**好的**结果，`码`和~~旧~~与***“重***点以及**[链](u)、**「引」**完'
  const bare = (length: number): boolean => /[*~`][*~`[“「]*$/u.test(text.slice(0, length))
  expect(drawnLengths([text]).filter((length) => length < text.length && bare(length))).toEqual([])
  // Marks whose own deadline ran out bring the character in as soon as it arrives.
  const waited = { source: '这是**', shown: 4, arrivals: [] }
  const arrived = arriveNativeChatText(waited, '这是**好的', 1000)
  expect(advanceNativeChatText(arrived, 1000, undefined, desktopNativeChatTextEnd).shown).toBe(5)
})
