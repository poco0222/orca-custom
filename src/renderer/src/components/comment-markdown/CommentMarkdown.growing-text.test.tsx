// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { memo, type ComponentProps } from 'react'

import CommentMarkdown, { type CommentMarkdownExtension } from './CommentMarkdown'

afterEach(cleanup)

type MarkdownNode = { type: string; data?: { hName?: string }; children?: MarkdownNode[] }

function emphasisAsSpan(node: MarkdownNode): void {
  for (const child of node.children ?? []) {
    if (child.type === 'emphasis') {
      child.data = { hName: 'span' }
    }
    emphasisAsSpan(child)
  }
}

const markedSpans: CommentMarkdownExtension = {
  remarkPlugins: [() => emphasisAsSpan],
  sanitizeAttributes: {},
  components: {
    span: memo(function Marked({ children }: ComponentProps<'span'>) {
      return <mark>{children}</mark>
    })
  }
}

describe('growing text', () => {
  it("keeps an extension's own spans while text grows and after", () => {
    const content = 'Read *the note* now'
    const view = render(<CommentMarkdown content={content} extension={markedSpans} growing />)
    expect(view.container.querySelector('mark')?.textContent).toBe('the note')
    expect(view.container.textContent).toBe(content.replaceAll('*', ''))
    view.rerender(<CommentMarkdown content={content} extension={markedSpans} />)
    expect(view.container.querySelector('mark')?.textContent).toBe('the note')
  })

  it("keeps a reader's range through growth, a following block and the end of the stream", () => {
    const first = 'Some words that keep'
    const view = render(<CommentMarkdown content={first} growing />)
    const text = view.container.querySelector('[data-growing-text]')?.firstChild
    if (!(text instanceof Text)) {
      throw new Error('No growing text')
    }
    const range = document.createRange()
    range.setStart(text, 5)
    range.setEnd(text, 10)
    const full = `${first} growing\n\nAnother paragraph`
    for (const props of [
      { content: `${first} growing`, growing: true },
      { content: full, growing: true },
      { content: full, growing: false }
    ]) {
      view.rerender(<CommentMarkdown {...props} />)
      expect(text.isConnected).toBe(true)
      expect(text.data).toBe('Some words that keep growing')
      expect(range.toString()).toBe('words')
    }
  })

  it('replaces text that was not only appended to', () => {
    const view = render(<CommentMarkdown content="Before the change" growing />)
    view.rerender(<CommentMarkdown content="After it" growing />)
    expect(view.container.textContent).toBe('After it')
  })
})
