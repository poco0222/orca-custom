import type { Nodes, Root } from 'mdast'
import remend from 'remend'

/** Text that stops growing on a held mark shows it after this long. */
export const STREAMING_TAIL_HOLD_MS = 1000

const PREFIX = String.raw`^[ \t>]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+)*`
const UNFINISHED_LINE = new RegExp(
  String.raw`[*_~\`\\]!?\[?$|^[ \t>]+$|${PREFIX}(?:\`{3}|~{3}|(?:--?|\+|1[.)])[ \t]*$)`
)
const LIST_MARKER_LINE = /^[ \t>]*(?:--?|\+|1[.)])[ \t]*$/
const EMPTY_ITEM_LINE = /^[ \t>]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]*)+$/

function isEscaped(text: string, index: number): boolean {
  let slashes = 0
  while (text[index - slashes - 1] === '\\') {
    slashes++
  }
  return slashes % 2 === 1
}

/** Where a code span the text leaves open starts, or -1. */
function openCodeSpan(text: string): number {
  let open = ''
  let start = -1
  for (const { 0: token, index } of text.matchAll(/\\+|`+/g)) {
    if (token[0] === '\\') {
      continue
    }
    if (start === -1) {
      open = token
      start = index
    } else if (open === token) {
      start = -1
    }
  }
  return start
}

function unfinishedCodeStart(text: string, line: number, start: number, value: string): number {
  const opening = /^(?:`{3,}|~{3,})/.exec(text.slice(start, line > start ? line : undefined))?.[0]
  if (!opening) {
    return text.length
  }
  if (start >= line) {
    return start
  }
  if (!/^[ \t>]*(?:`*|~*)$/.test(text.slice(line))) {
    return text.length
  }
  // A closing fence's indent is held with it, or the code would gain a line and lose it again.
  const run = /^ {0,3}(`*|~*)$/.exec(value.slice(value.lastIndexOf('\n') + 1))?.[1]
  return run !== undefined && opening.startsWith(run) && run.length < opening.length
    ? line
    : text.length
}

function unfinishedMarkStart(text: string, from: number, container: number): number {
  const mark = /(?:\\|[*_~`]+)!?\[?$/.exec(text.slice(from))
  if (!mark) {
    return text.length
  }
  let start = from + mark.index
  if (isEscaped(text, start)) {
    start++
  }
  const run = /^(?:\\|[*_~`]+)/.exec(text.slice(start))?.[0]
  // After a word, underscores and one tilde stay literal.
  const literal = /^(?:_+|~)$/.test(run ?? '') && /[\p{L}\p{N}]$/u.test(text.slice(from, start))
  return !run || literal || openCodeSpan(text.slice(container, start)) !== -1 ? text.length : start
}

/** Where a growing block's readable text ends: what follows is a mark or fence whose meaning the
 *  next characters decide. Only its last line is ever held. */
export function streamingTailEnd(
  text: string,
  tree: Root | undefined,
  parse: (source: string) => Root
): number {
  const line = text.lastIndexOf('\n') + 1
  if (!UNFINISHED_LINE.test(text.slice(line))) {
    return text.length
  }
  const path: Nodes[] = [tree ?? parse(text)]
  let interrupts = false
  for (let node = path[0]; 'children' in node && node.children.length > 0;) {
    const before = node.children.at(-2)
    const last: Nodes = node.children.at(-1)!
    // A list that starts right under a paragraph is only a list once its first item has text.
    if (last.type === 'list') {
      interrupts =
        last.children.length === 1 &&
        before?.type === 'paragraph' &&
        before.position?.end.line === (last.position?.start.line ?? 0) - 1
    }
    path.push(last)
    node = last
  }
  const leaf = path.at(-1)!
  const start = leaf.position?.start.offset
  const block = path.findLast((node) => /^(?:paragraph|heading|tableCell)$/.test(node.type))
  const blockStart = block?.position?.start.offset
  if (start === undefined) {
    return text.length
  }
  let end = text.length
  if (blockStart !== undefined && blockStart < line && LIST_MARKER_LINE.test(text.slice(line))) {
    return line
  }
  if (leaf.type === 'code') {
    end = unfinishedCodeStart(text, line, start, leaf.value)
  } else if (
    leaf.type === 'text' &&
    leaf.position?.end.offset === text.length &&
    blockStart !== undefined
  ) {
    end = unfinishedMarkStart(text, start, blockStart)
  } else if (
    (leaf.type === 'thematicBreak' || leaf.type === 'listItem') &&
    /^(?:\*+|_+)$/.test(text.slice(start))
  ) {
    end = start
  }
  return end < text.length && interrupts && EMPTY_ITEM_LINE.test(text.slice(line, end)) ? line : end
}

/** Stars that may belong to a path pattern, such as src/*.ts, unless the parser pairs them. */
const PATTERN_STARS = /(?<![\\*])\*(?=[./])|\*\*(?=\/\*)|(?<=\/)\*\*(?=[./])/g
const STAR_STAND_IN = '\uE000'

/** Offsets of the marks around emphasis that closes by `end`. */
function pairedMarks(node: Nodes, end: number, marks = new Set<number>()): Set<number> {
  if (!('children' in node)) {
    return marks
  }
  if (node.type === 'emphasis' || node.type === 'strong') {
    const start = node.position?.start.offset ?? 0
    const close = node.position?.end.offset ?? Infinity
    if (close <= end) {
      for (let i = node.type === 'strong' ? 2 : 1; i > 0; i--) {
        marks.add(start + i - 1).add(close - i)
      }
    }
  }
  for (const child of node.children) {
    pairedMarks(child, end, marks)
  }
  return marks
}

function lastLeafBlock(tree: Root): Nodes {
  let node: Nodes = tree
  while (
    'children' in node &&
    node.children.length > 0 &&
    !/^(?:paragraph|heading|tableCell)$/.test(node.type)
  ) {
    node = node.children.at(-1)!
  }
  return node
}

/** The marks the parser pairs. Not yet settled: one at the very end, which may still grow, and one
 *  in a code span still open. */
function settledMarks(text: string, tree: Root): Set<number> {
  const start = lastLeafBlock(tree).position?.start.offset ?? 0
  const code = openCodeSpan(text.slice(start))
  return pairedMarks(tree, code === -1 ? text.length - 1 : start + code)
}

/** Closes the markup a growing block leaves open. The tree may cover more than the text. */
export function closeStreamingMarkup(
  text: string,
  math: boolean,
  tree: Root | undefined,
  parse: (source: string) => Root
): string {
  // Code has no markup to close, so a long block is not scanned again.
  if (tree && lastLeafBlock(tree).type === 'code') {
    return text
  }
  const options = {
    linkMode: 'text-only' as const,
    ...(math ? { katex: false, inlineKatex: false } : {})
  }
  let paired: Set<number> | undefined
  const masked = text.includes(STAR_STAND_IN)
    ? text
    : text.replace(PATTERN_STARS, (stars, offset: number) => {
        paired ??= settledMarks(text, tree ?? parse(text))
        return paired.has(offset) ? stars : STAR_STAND_IN.repeat(stars.length)
      })
  const closed = remend(masked, options)
  return masked === text ? closed : closed.replaceAll(STAR_STAND_IN, '*')
}
