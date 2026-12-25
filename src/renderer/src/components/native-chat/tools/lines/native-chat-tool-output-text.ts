/** Chunks kept apart before they are joined again. */
const MAX_OUTPUT_CHUNKS = 200

function commonPrefixLength(a: string, b: string): number {
  if (b.startsWith(a)) {
    return a.length
  }
  const limit = Math.min(a.length, b.length)
  let index = 0
  while (index < limit && a.charCodeAt(index) === b.charCodeAt(index)) {
    index += 1
  }
  return index
}

export function selectionTouches(element: HTMLElement): boolean {
  const selection = element.ownerDocument.getSelection()
  return (
    selection !== null &&
    !selection.isCollapsed &&
    (element.contains(selection.anchorNode) || element.contains(selection.focusNode))
  )
}

/** Draws `next` over `previous`, leaving every character they share in its node: replacing a text
 *  node's whole value, as React does, drops the reader's selection. */
export function drawToolOutput(
  pre: HTMLElement,
  previous: string,
  next: string,
  fades: boolean
): void {
  if (previous === next) {
    return
  }
  const shared = commonPrefixLength(previous, next)
  let extra = previous.length - shared
  while (extra > 0 && pre.lastChild) {
    const chunk = pre.lastChild
    const text = chunk.firstChild ?? chunk
    const length = text.textContent?.length ?? 0
    if (length <= extra || !(text instanceof Text)) {
      chunk.remove()
    } else {
      text.deleteData(length - extra, extra)
    }
    extra -= length
  }
  const added = next.slice(shared)
  if (added) {
    if (fades && shared > 0) {
      const chunk = document.createElement('span')
      chunk.dataset.flowTool = 'fresh'
      chunk.textContent = added
      pre.append(chunk)
    } else {
      pre.append(added)
    }
  }
  if (pre.childNodes.length > MAX_OUTPUT_CHUNKS && !selectionTouches(pre)) {
    pre.replaceChildren(next)
  }
}
