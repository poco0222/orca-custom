// What a reply's drawn Markdown is written out in: characters, and elements shown whole.

import {
  NATIVE_CHAT_REVEAL_BLOCK_PAUSE,
  nativeChatRevealStride,
  type NativeChatRevealText
} from '../../../../../shared/native-chat/transcript/row-content/native-chat-text-reveal-front'
import { SPACELESS_SCRIPT_RANGES } from '../../../../../shared/native-chat/transcript/row-content/native-chat-text-reveal'

/** A text node, or an element that appears whole and counts as one unit. */
type FlowRun = { node: Text | Element; start: number; length: number }
/** An element with paint of its own (a chip, a frame, a list marker) that waits for the front. */
type FlowMark = { element: Element; at: number }

export type NativeChatFlowUnits = {
  runs: FlowRun[]
  marks: FlowMark[]
  /** All units, with a stand-in for each whole element. */
  text: string
  /** Each top-level node and the unit it starts at. */
  blocks: { node: Node; at: number }[]
}

export const NO_FLOW_UNITS: NativeChatFlowUnits = { runs: [], marks: [], text: '', blocks: [] }

const WHOLE = '\uFFFC'
const WHOLE_TAGS = new Set(
  'img svg video audio iframe canvas webview object input button hr'.split(' ')
)
/** Inline text with a line, chip or marker of its own; native-chat-flow-reveal.css names them too. */
const DECORATED_TAGS = new Set('a del s ins u code kbd mark li'.split(' '))
const FRAME_TAGS = new Set('pre table blockquote tr'.split(' '))
const TEXT_BLOCK_TAGS = new Set('p ul ol h1 h2 h3 h4 h5 h6 span'.split(' '))
const LINE = 'p, li, h1, h2, h3, h4, h5, h6, tr, pre, blockquote'
const WHOLE_STRIDE = 4

const UNFINISHED_WORD = new RegExp(`[^\\s${WHOLE}${SPACELESS_SCRIPT_RANGES}]+$`, 'u')
/** Code fonts draw some neighbouring symbols as one glyph, so they appear together. */
const JOINED_SYMBOLS = /[!-/:-@[-`{-~]{2,}/g

/** Text whose every UTF-16 unit is a character of its own. */
const SIMPLE_TEXT = /^[\p{ASCII}\p{P}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000]*$/u

const graphemes =
  typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('und', { granularity: 'grapheme' })
    : undefined

const isElement = (node: Node): node is Element => node.nodeType === Node.ELEMENT_NODE
const isText = (node: Node): node is Text => node.nodeType === Node.TEXT_NODE

/** Controls and labels around the text, which come and go with the frame they are in. */
function isChrome(element: Element, inCode: boolean): boolean {
  return (
    element.hasAttribute('data-native-chat-find-skip') ||
    element.classList.contains('sr-only') ||
    (inCode && element.localName === 'button')
  )
}

/** Reads the reply from `first`, one of its top-level nodes, to its end. */
export function readNativeChatFlowUnits(first: Node | null): NativeChatFlowUnits {
  const runs: FlowRun[] = []
  const marks: FlowMark[] = []
  const parts: string[] = []
  let length = 0
  const add = (node: Text | Element, text: string): void => {
    runs.push({ node, start: length, length: text.length })
    parts.push(text)
    length += text.length
  }
  const readCode = (node: Node): void => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (isText(child)) {
        add(child, child.data)
      } else {
        readCode(child)
      }
    }
  }
  /** `framedAt` is where the nearest frame starts; one inside it at the same place needs no wait. */
  const read = (node: Node, framedAt: number, inCode: boolean, top: boolean): void => {
    if (isText(node)) {
      add(node, node.data)
      return
    }
    if (!isElement(node) || isChrome(node, inCode)) {
      return
    }
    const tag = node.localName
    if (WHOLE_TAGS.has(tag) || node.hasAttribute('data-math-source')) {
      marks.push({ element: node, at: length })
      add(node, WHOLE)
      return
    }
    let frame = framedAt
    if (FRAME_TAGS.has(tag) || (top && !TEXT_BLOCK_TAGS.has(tag))) {
      if (framedAt !== length) {
        marks.push({ element: node, at: length })
        frame = length
      }
    } else if (DECORATED_TAGS.has(tag)) {
      marks.push({ element: node, at: length })
    }
    if (tag === 'pre') {
      readCode(node)
      return
    }
    const code = inCode || node.hasAttribute('data-native-chat-code-block')
    for (let child = node.firstChild; child; child = child.nextSibling) {
      read(child, frame, code, false)
    }
  }
  const blocks: NativeChatFlowUnits['blocks'] = []
  for (let node = first; node; node = node.nextSibling) {
    blocks.push({ node, at: length })
    read(node, -1, false, true)
  }
  return { runs, marks, text: parts.join(''), blocks }
}

/** The run holding unit `at`, or the last one. */
export function flowRunAt(runs: readonly FlowRun[], at: number): number {
  let low = 0
  let high = runs.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (runs[middle]!.start <= at) {
      low = middle
    } else {
      high = middle - 1
    }
  }
  return low
}

function textStrides(text: string, code: boolean): number[] {
  if (!code && text.trim() === '' && text.includes('\n')) {
    return Array.from<number>({ length: text.length }).fill(0)
  }
  const strides = Array.from(text.split(''), nativeChatRevealStride)
  const join = (start: number, end: number): void => {
    for (let at = start + 1; at < end; at++) {
      strides[at] = 0
    }
  }
  if (graphemes && !SIMPLE_TEXT.test(text)) {
    for (const { segment, index } of graphemes.segment(text)) {
      join(index, index + segment.length)
    }
  }
  for (const symbols of text.matchAll(JOINED_SYMBOLS)) {
    join(symbols.index, symbols.index + symbols[0].length)
  }
  return strides
}

function topLevelOf(node: Node, root: Node): Node {
  let top = node
  while (top.parentNode && top.parentNode !== root) {
    top = top.parentNode
  }
  return top
}

function unfinishedEnd({ runs, text }: NativeChatFlowUnits): NativeChatRevealText['unfinished'] {
  const last = runs.findLast(({ start, length }) => text.slice(start, start + length).trim() !== '')
  // Code lines don't wrap, so their ends never move.
  if (!last || !isText(last.node) || last.node.parentElement?.closest('pre')) {
    return { kind: 'character', length: 0 }
  }
  const end = last.start + last.length
  const word = UNFINISHED_WORD.exec(text.slice(Math.max(0, end - 64), end))
  const after = text.length - end
  return word
    ? { kind: 'word', length: word[0].length + after }
    : { kind: 'character', length: 1 + after }
}

/** The reply's units from `from` on, as the front takes them. */
export function hiddenNativeChatFlowText(
  root: Node,
  units: NativeChatFlowUnits,
  from: number
): NativeChatRevealText {
  const { runs, text } = units
  const strides: number[] = []
  const lineStarts: number[] = []
  if (from >= text.length) {
    return { strides, lineStarts, unfinished: { kind: 'character', length: 0 } }
  }
  const first = flowRunAt(runs, from)
  const before = runs[first - 1]?.node
  let top = before && topLevelOf(before, root)
  let line = before?.parentElement?.closest(LINE)
  for (let index = first; index < runs.length; index++) {
    const { node, start, length } = runs[index]!
    const run = isText(node)
      ? textStrides(node.data, node.parentElement?.closest('pre') != null)
      : [WHOLE_STRIDE]
    const skipped = Math.max(0, from - start)
    const nodeTop = topLevelOf(node, root)
    const nodeLine = node.parentElement?.closest(LINE)
    if (skipped === 0 && run[0]! > 0) {
      if (nodeLine !== line || nodeTop !== top) {
        lineStarts.push(strides.length)
      }
      if (top && nodeTop !== top) {
        run[0]! += NATIVE_CHAT_REVEAL_BLOCK_PAUSE
      }
      top = nodeTop
      line = nodeLine
    }
    for (let at = skipped; at < length; at++) {
      if (text[start + at - 1] === '\n' && run[at]! > 0 && at > 0) {
        lineStarts.push(strides.length)
      }
      strides.push(run[at]!)
    }
  }
  return { strides, lineStarts, unfinished: unfinishedEnd(units) }
}
