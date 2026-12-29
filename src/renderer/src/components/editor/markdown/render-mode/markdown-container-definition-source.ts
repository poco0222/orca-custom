import {
  createMarkdownFenceTracker,
  forEachMarkdownLine
} from '../../../../../../shared/markdown/markdown-fence-scanner'

// A label right after nothing but quote and list markers, the only place a container can open a definition.
const DEFINITION_LABEL =
  /^(?:[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t])))*[ \t]*\[(?:\\[^]|[^[\]\\])*\]:/m
const CONTAINER_START = /^ {0,3}(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t]|$))/
const CONTAINER_MARKERS = /^(?:[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t]))[ \t]?)+/gm

function indentWidth(line: string): number {
  let width = 0
  for (const character of line) {
    if (character === '\t') {
      width += 4 - (width % 4)
    } else if (character === ' ') {
      width += 1
    } else {
      break
    }
  }
  return width
}

/** The quotes and top-level list items that may define references, so a parser can check them without the rest of the document. */
export function getContainersThatMayDefineReferences(content: string): string[] {
  if (!DEFINITION_LABEL.test(content)) {
    return []
  }
  const fence = createMarkdownFenceTracker()
  const containers: string[] = []
  let container = ''
  // Where the open list item's text starts; lines indented this far stay in it, fences and blank lines included.
  let itemIndent = Infinity
  let afterBlank = false
  const endContainer = (): void => {
    if (DEFINITION_LABEL.test(container)) {
      containers.push(container)
    }
    container = ''
    itemIndent = Infinity
  }

  forEachMarkdownLine(content, (lineStart, lineEnd) => {
    const line = content.slice(lineStart, lineEnd)
    const isBlank = line.trim() === ''
    if (container && !fence.insideFence) {
      if (isBlank ? itemIndent !== Infinity : indentWidth(line) >= itemIndent) {
        container += `${line}\n`
        afterBlank = isBlank
        return
      }
    }
    const isFenceLine = fence.consume(line)
    const start = fence.insideFence || isFenceLine ? null : CONTAINER_START.exec(line)
    if (start) {
      const isQuote = start[0].endsWith('>')
      // Consecutive quote lines are one quote; every list marker opens its own item.
      if (!isQuote || afterBlank || itemIndent !== Infinity) {
        endContainer()
      }
      itemIndent = isQuote ? Infinity : start[0].length + 1
      container += `${line}\n`
    } else if (container && !isBlank && !isFenceLine && !afterBlank) {
      // Unmarked text right after a container still belongs to its paragraph.
      container += `${line}\n`
    } else {
      endContainer()
    }
    afterBlank = isBlank
  })
  endContainer()
  return containers
}

export function stripContainerMarkers(container: string): string {
  return container.replace(CONTAINER_MARKERS, '')
}
