import type { MarkdownToken, MarkdownTokenizer } from '@tiptap/core'
import { OrderedList, ORDERED_LIST_MARKER_PATTERN } from '@tiptap/extension-list'

// Same as the base tokenizer's paragraph-interrupter patterns, which it does not export.
const paragraphInterrupters = [
  /^#{1,6}(?:\s|$)/,
  /^[-+*]\s+/,
  /^(?:```|~~~)/,
  /^\$\$/,
  /^(?:(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})$/
]

const orderedListMarker = new RegExp(`^\\s*(?:${ORDERED_LIST_MARKER_PATTERN})[.)]`)
const orderedListStart = new RegExp(`^\\s*(?:${ORDERED_LIST_MARKER_PATTERN})[.)]\\s`)
const lineTerminator = /[\n\r\u2028\u2029]/

/** Linear form of the base's item pattern `^(\s*)(marker)([.)])\s+(.*)$` (no m flag), which
 *  backtracks quadratically on long whitespace: `\s+` may cross line terminators, `.*` may not. */
function isOrderedListItem(line: string): boolean {
  const marker = orderedListMarker.exec(line)
  if (!marker) {
    return false
  }
  const rest = line.slice(marker[0].length)
  const content = rest.trimStart()
  return content.length < rest.length && !lineTerminator.test(content)
}

const baseTokenizer = OrderedList.config.markdownTokenizer as MarkdownTokenizer

/** The base tokenizer splits all remaining source into lines for every list, which is quadratic in
 *  large files. It always stops at an unindented, non-item line that interrupts a paragraph or comes
 *  after a blank line in the same item, so cut there. */
function boundOrderedListSource(src: string): string {
  let lineStart = src.indexOf('\n') + 1
  // Like the base, per item: a blank line anywhere in the item ends lazy continuation.
  let sawBlankLine = false
  while (lineStart > 0 && lineStart < src.length) {
    const lineEnd = src.indexOf('\n', lineStart)
    const line = src.slice(lineStart, lineEnd === -1 ? undefined : lineEnd)
    if (isOrderedListItem(line)) {
      sawBlankLine = false
    } else if (line.trim() === '') {
      sawBlankLine = true
    } else if (
      !/^\s/.test(line) &&
      (sawBlankLine || paragraphInterrupters.some((pattern) => pattern.test(line)))
    ) {
      // Exclude the newline too: a trailing empty line would join the list's raw source.
      return src.slice(0, lineStart - 1)
    }
    if (lineEnd === -1) {
      break
    }
    lineStart = lineEnd + 1
  }
  return src
}

const fenceStart = /^(?:```|~~~)/
const indentedFence = /\n {3,}(?:```|~~~)/
const fenceItemHead = /^( *)\d+[.)]( {1,4})(?!```|~~~)\S/
const listMarker = /^(?:[-+*]|\d+[.)])(?:\s|$)/
const codeFenceOpening = /^( *)(`{3,}(?=[^`]*$)|~{3,})/

/** The base strips one column fewer than the item's content column (more after a wide marker gap),
 *  then trims only the first block line. A leading fence loses its indent while its code keeps the
 *  excess, so every save shifts the code right. Removes that excess from lines[head + 1, end). */
function alignLeadingCodeFence(lines: string[], head: number, end: number): boolean {
  const item = fenceItemHead.exec(lines[head])
  if (!item) {
    return false
  }
  const margin = ' '.repeat(item[0].length - 1)
  const strippedByBase = margin.length - item[2].length

  let open = head + 1
  let sawBlankLine = false
  for (; open < end; open += 1) {
    const text = lines[open].trimStart()
    if (text === '') {
      sawBlankLine = true
    } else if (fenceStart.test(text)) {
      break
    } else if (
      sawBlankLine ||
      text.startsWith('>') ||
      paragraphInterrupters.some((pattern) => pattern.test(text))
    ) {
      // Another block comes first, so marked removes the fence's own indent from its code.
      return false
    }
  }
  const fence = open < end ? codeFenceOpening.exec(lines[open]) : null
  if (!fence || !fence[1].startsWith(margin) || fence[1].length > margin.length + 3) {
    return false
  }
  if (fence[1] !== margin && listMarker.test(lines[head].slice(margin.length))) {
    // In `1. - a` a deeper fence belongs to the inner list.
    return false
  }

  const closing = new RegExp(`^ {0,3}${fence[2]}[~\`]* *$`)
  const alignedLines = [lines[open].slice(fence[1].length - strippedByBase)]
  let closed = false
  for (let index = open + 1; index < end && !closed; index += 1) {
    const line = lines[index]
    if (line.trim() !== '' && !line.startsWith(margin)) {
      return false
    }
    // Like CommonMark, remove at most the fence's own indent from each code line.
    const indent = Math.min(line.search(/[^ ]|$/), fence[1].length)
    closed = closing.test(line.slice(margin.length))
    if (!closed && closing.test(line.slice(indent))) {
      // Too deep to close the fence in the source, but it would once aligned.
      return false
    }
    alignedLines.push(line.slice(Math.max(0, indent - strippedByBase)))
  }
  if (!closed && lines[end]?.startsWith(margin)) {
    // Code such as `1. x` makes the base split the fence; leave that case exactly as it was.
    return false
  }
  alignedLines.forEach((line, offset) => {
    lines[open + offset] = line
  })
  return true
}

/** Keeps the line count, and returns the same string when no fence needs aligning. */
function alignOrderedListCodeFences(src: string): string {
  if (!indentedFence.test(src)) {
    return src
  }
  const lines = src.split('\n')
  let aligned = false
  let head = 0
  for (let index = 1; index <= lines.length; index += 1) {
    if (index === lines.length || isOrderedListItem(lines[index])) {
      aligned = alignLeadingCodeFence(lines, head, index) || aligned
      head = index
    }
  }
  return aligned ? lines.join('\n') : src
}

/** Both tokens come from the same item lines, so they nest identically; a nested list is always last. */
function copyListRaw(from: MarkdownToken, to: MarkdownToken): void {
  to.raw = from.raw
  from.items?.forEach((item, index) => {
    const target = to.items?.[index]
    if (!target) {
      return
    }
    target.raw = item.raw
    const nested = item.tokens?.at(-1)
    const targetNested = target.tokens?.at(-1)
    if (nested?.type === 'list' && targetNested) {
      copyListRaw(nested, targetNested)
    }
  })
}

const structureOnlyLexer = { inlineTokens: () => [], blockTokens: () => [] }

export const RichMarkdownOrderedList = OrderedList.extend({
  addAttributes() {
    // Why: Markdown reads only numeric markers, so a lettered HTML paste shows and saves as "1."
    const { type: _letteredType, ...attributes } = this.parent?.() ?? {}
    return attributes
  },
  markdownTokenizer: {
    ...baseTokenizer,
    tokenize(src, tokens, lexer) {
      // Why: the base tokenizer scans the full remaining source before rejecting a non-list, and
      // accepts exactly when its first line is an item. Check the marker first: most calls are prose.
      if (!orderedListStart.test(src)) {
        return undefined
      }
      const firstLineEnd = src.indexOf('\n')
      if (!isOrderedListItem(firstLineEnd === -1 ? src : src.slice(0, firstLineEnd))) {
        return undefined
      }
      const source = boundOrderedListSource(src)
      const aligned = alignOrderedListCodeFences(source)
      const token = baseTokenizer.tokenize(aligned, tokens, lexer)
      if (token && aligned !== source) {
        // Why: marked advances by raw, so it must be the original text rather than the aligned copy.
        const original = baseTokenizer.tokenize(source, [], structureOnlyLexer)
        if (original) {
          copyListRaw(original, token)
        }
      }
      return token
    }
  }
})
