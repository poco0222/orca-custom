const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/
const FULL_WIDTH = /^[\u3000-\u30ff\u3400-\u9fff\uac00-\ud7a3\uff01-\uff60]+$/
const TAIL_UNITS = 4
const MIN_UNITS = 12

/** Splits off a short tail that stays while the head is clipped: similar tasks often differ only at the end. */
export function treeTitleParts(text: string): { head: string; tail: string; wide?: boolean } {
  const title = text.replace(/\s+/g, ' ').trim()
  // Split boxes would put right-to-left text in the wrong order.
  if (RTL.test(title)) {
    return { head: title, tail: '' }
  }
  const chars = Array.from(graphemes.segment(title), ({ segment }) => segment)
  // CJK and emoji take about twice a Latin letter's width.
  const units = (char: string): number => (char.charCodeAt(0) < 0x1100 ? 1 : 2)
  if (chars.reduce((sum, char) => sum + units(char), 0) < MIN_UNITS) {
    return { head: title, tail: '' }
  }
  let at = chars.length
  for (let room = TAIL_UNITS; room >= units(chars[at - 1]); at--) {
    room -= units(chars[at - 1])
  }
  return {
    head: chars.slice(0, at).join(''),
    tail: chars.slice(at).join(''),
    wide: FULL_WIDTH.test(title)
  }
}
