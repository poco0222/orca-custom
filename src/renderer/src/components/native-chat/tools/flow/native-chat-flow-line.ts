/** What one working row says, as drawn: parts that can stay or go, each with its letters' places. */
export type FlowPart = {
  text: string
  group: FlowGroup
  look: FlowLook
  x: number
  width: number
  letters: { text: string; dx: number }[]
}
export type FlowGroup = 'words' | 'side'
/** `color` is empty where the text has its group's own. */
type FlowLook = Pick<
  CSSStyleDeclaration,
  | 'color'
  | 'fontFamily'
  | 'fontSize'
  | 'fontStyle'
  | 'fontVariantNumeric'
  | 'fontWeight'
  | 'opacity'
>

const PARTS = /[\s/.:,·…-]+|\p{Script=Han}|[^\s/.:,·…\-\p{Script=Han}]+/gu
/** Signs a coding font may join, kept whole; otherwise single characters. */
const LETTERS = /[&=<>|\-!:.+*/~_#]{2,}|f[fijl]+|./gu
/** Joined scripts, marks and emoji sequences are shaped as words, so they are never taken apart. */
const PLAIN =
  /^[\p{Script=Latin}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Greek}\p{N}\p{P}\p{S}ー]+$/u

function lookOf(parent: Element, source: Element): FlowLook {
  const { color, opacity } = getComputedStyle(source)
  const own = getComputedStyle(parent)
  return {
    color: own.color === color ? '' : own.color,
    fontFamily: own.fontFamily,
    fontSize: own.fontSize,
    fontStyle: own.fontStyle,
    fontVariantNumeric: own.fontVariantNumeric,
    fontWeight: own.fontWeight,
    opacity
  }
}

let pen: CanvasRenderingContext2D | null = null
function ellipsisWidth({ fontFamily, fontSize, fontStyle, fontWeight }: FlowLook): number {
  pen ??= document.createElement('canvas').getContext('2d')
  if (!pen) {
    return 0
  }
  // Not the `font` shorthand: it reads empty wherever tabular figures are set.
  pen.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`
  return pen.measureText('…').width
}

/** Reads the row's marked texts where the browser laid them out, cut off where its ellipsis cuts them. */
export function readFlowLine(row: HTMLElement): FlowPart[] {
  const parts: FlowPart[] = []
  const left = row.getBoundingClientRect().left
  const range = document.createRange()
  for (const source of row.querySelectorAll<HTMLElement>('[data-flow-words]')) {
    const group = source.dataset.flowWords === 'side' ? 'side' : 'words'
    const texts = document.createTreeWalker(source, NodeFilter.SHOW_TEXT)
    while (texts.nextNode()) {
      const node = texts.currentNode
      if (!(node instanceof Text)) {
        continue
      }
      const parent = node.parentElement ?? source
      const look = lookOf(parent, source)
      const edge = Math.min(
        source.getBoundingClientRect().right,
        parent.getBoundingClientRect().right
      )
      range.selectNodeContents(node)
      const cut = range.getBoundingClientRect().right > edge + 0.5
      const limit = cut ? edge - ellipsisWidth(look) : Infinity
      let stop: number | null = null
      for (const { 0: text, index } of node.data.matchAll(PARTS)) {
        if (stop !== null) {
          break
        }
        if (!text.trim()) {
          continue
        }
        const part: FlowPart = { text: '', group, look, x: 0, width: 0, letters: [] }
        const plain = PLAIN.test(text.trim())
        for (const letter of plain ? text.matchAll(LETTERS) : [{ 0: text, index: 0 }]) {
          if (!letter[0].trim()) {
            continue
          }
          range.setStart(node, index + letter.index)
          range.setEnd(node, index + letter.index + letter[0].length)
          const box = range.getBoundingClientRect()
          if (box.right > limit + 0.1) {
            stop = box.left - left
            break
          }
          if (!part.letters.length) {
            part.x = box.left - left
          }
          part.text += letter[0]
          part.width = box.right - left - part.x
          part.letters.push({ text: letter[0], dx: box.left - left - part.x })
        }
        if (part.letters.length) {
          parts.push(part)
        }
      }
      if (stop !== null) {
        parts.push({
          text: '…',
          group,
          look,
          x: stop,
          width: edge - left - stop,
          letters: [{ text: '…', dx: 0 }]
        })
      }
    }
  }
  return parts
}

const same = (a: FlowPart, b: FlowPart): boolean =>
  a.text === b.text &&
  a.look.color === b.look.color &&
  a.look.fontFamily === b.look.fontFamily &&
  a.look.fontSize === b.look.fontSize &&
  a.look.fontStyle === b.look.fontStyle &&
  a.look.fontWeight === b.look.fontWeight &&
  a.look.opacity === b.look.opacity &&
  // Tabular figures only tell digits apart.
  (a.look.fontVariantNumeric === b.look.fontVariantNumeric || !/\d/.test(a.text))

/** Words keep whatever is said again in the same order and near its old place. */
function keepWords(before: FlowPart[], after: FlowPart[], keep: Map<number, number>): void {
  const near = 90
  const fits = (i: number, j: number): boolean =>
    same(before[i], after[j]) && Math.abs(before[i].x - after[j].x) <= near
  const best = Array.from({ length: before.length + 1 }, () =>
    Array.from<number>({ length: after.length + 1 }).fill(0)
  )
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      best[i][j] = fits(i, j) ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1])
    }
  }
  for (let i = 0, j = 0; i < before.length && j < after.length;) {
    if (fits(i, j)) {
      keep.set(j++, i++)
    } else if (best[i + 1][j] >= best[i][j + 1]) {
      i++
    } else {
      j++
    }
  }
}

/** The line beside keeps its shared start, and a shared end that has hardly moved. */
function keepSide(before: FlowPart[], after: FlowPart[], keep: Map<number, number>): number {
  const most = Math.min(before.length, after.length)
  let head = 0
  while (head < most && same(before[head], after[head])) {
    head++
  }
  const carried = head ? after[0].x - before[0].x : 0
  let tail = 0
  while (
    tail < most - head &&
    same(before[before.length - 1 - tail], after[after.length - 1 - tail]) &&
    Math.abs(after[after.length - 1 - tail].x - before[before.length - 1 - tail].x - carried) <= 17
  ) {
    tail++
  }
  for (let i = 0; i < head; i++) {
    keep.set(i, i)
  }
  for (let i = 1; i <= tail; i++) {
    keep.set(after.length - i, before.length - i)
  }
  return carried
}

/** Pairs each part said again with its earlier self; `carried` is how far the whole line beside has moved. */
export function matchFlowLines<T extends FlowPart>(
  before: readonly T[],
  after: readonly FlowPart[]
): { kept: Map<FlowPart, T>; carried: number } {
  const kept = new Map<FlowPart, T>()
  let carried = 0
  for (const group of ['words', 'side'] as const) {
    const old = before.filter((part) => part.group === group)
    const next = after.filter((part) => part.group === group)
    const keep = new Map<number, number>()
    if (group === 'words') {
      keepWords(old, next, keep)
    } else {
      carried = keepSide(old, next, keep)
    }
    for (const [j, i] of keep) {
      kept.set(next[j], old[i])
    }
  }
  return { kept, carried }
}
