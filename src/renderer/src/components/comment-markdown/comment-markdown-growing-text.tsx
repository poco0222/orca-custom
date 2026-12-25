// A streaming reply's text grows by appending to its nodes. React rewrites a grown text node whole,
// which collapses a reader's selection in it.

import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import type { Element, Root } from 'hast'
import type { ExtraProps } from 'react-markdown'

/** Elements whose renderers read their text. */
const OWN_TEXT_TAGS = new Set(['a', 'code', 'pre', 'kbd', 'svg', 'math'])

function isMath(node: Element): boolean {
  const { className, dataMathSource } = node.properties
  return dataMathSource !== undefined || (Array.isArray(className) && className.includes('katex'))
}

function wrapText(node: Root | Element): void {
  node.children.forEach((child, index) => {
    if (child.type === 'text' && child.value.trim() !== '') {
      node.children[index] = {
        type: 'element',
        tagName: 'span',
        properties: { dataGrowingText: '' },
        children: [child]
      }
    } else if (child.type === 'element' && !OWN_TEXT_TAGS.has(child.tagName) && !isMath(child)) {
      wrapText(child)
    }
  })
}

export function rehypeGrowingText(): (tree: Root) => void {
  return wrapText
}

export function isGrowingText(node: Element | undefined): boolean {
  return node?.properties.dataGrowingText !== undefined
}

export function CommentMarkdownGrowingText({
  children
}: ComponentProps<'span'> & ExtraProps): React.JSX.Element {
  const text = String(children ?? '')
  const span = useRef<HTMLSpanElement>(null)
  // React owns only the first text; from then on the effect below keeps the node.
  const [first] = useState(text)
  useLayoutEffect(() => {
    const node = span.current?.firstChild
    if (!(node instanceof Text) || node.data === text) {
      return
    }
    if (text.startsWith(node.data)) {
      node.appendData(text.slice(node.length))
    } else {
      node.data = text
    }
  }, [text])
  return (
    <span ref={span} data-growing-text="">
      {first}
    </span>
  )
}
