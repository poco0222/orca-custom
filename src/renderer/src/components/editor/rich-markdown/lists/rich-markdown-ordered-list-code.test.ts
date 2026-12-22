// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { OrderedList } from '@tiptap/extension-list'
import { createRichMarkdownHtmlSuperscriptLinkContext } from '../citations/rich-markdown-html-superscript-link-context'
import { serializeRichMarkdownForReconcile } from '../document/rich-markdown-reconcile-serializer'
import { commitRichMarkdownSerialization } from '../document/rich-markdown-serialization-commit'
import { createRichMarkdownEditorCodec } from '../document/rich-markdown-source-transport'
import { encodeRawMarkdownHtmlForRichEditor } from '../raw-source/raw-markdown-html'
import { createRichMarkdownExtensions } from '../schema/rich-markdown-extensions'
import { RichMarkdownOrderedList } from './rich-markdown-ordered-list'

const createLinkContext = () =>
  createRichMarkdownHtmlSuperscriptLinkContext({
    sourceFilePath: '',
    worktreeId: '',
    worktreeRoot: null,
    sourceOwner: { kind: 'unknown' }
  })

function withEditor<T>(source: string, run: (editor: Editor) => T): T {
  const codec = createRichMarkdownEditorCodec()
  const editor = new Editor({
    element: null,
    extensions: createRichMarkdownExtensions({
      codec,
      htmlSuperscriptLinks: true,
      htmlSuperscriptLinkContext: createLinkContext()
    }),
    content: encodeRawMarkdownHtmlForRichEditor(source, codec, { htmlSuperscriptLinks: true }),
    contentType: 'markdown'
  })
  try {
    return run(editor)
  } finally {
    editor.destroy()
  }
}

const reopen = (source: string) => withEditor(source, (editor) => editor.getMarkdown())

const codeOf = (source: string) =>
  withEditor(source, (editor) => {
    const blocks: string[] = []
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'codeBlock') {
        blocks.push(node.textContent)
      }
    })
    return blocks
  })

function insertAfterAndSave(source: string, anchor: string, text: string): string {
  return withEditor(source, (editor) => {
    const refs = {
      originalSourceRef: { current: source },
      baseCanonicalRef: { current: editor.getMarkdown() },
      lastCommittedMarkdownRef: { current: source }
    }
    let position = -1
    editor.state.doc.descendants((node, pos) => {
      const offset = node.isText ? (node.text ?? '').indexOf(anchor) : -1
      if (position === -1 && offset !== -1) {
        position = pos + offset + anchor.length
      }
    })
    expect(position).toBeGreaterThan(-1)
    editor.view.dispatch(editor.state.tr.insertText(text, position))
    return commitRichMarkdownSerialization(editor, refs, (markdown) =>
      serializeRichMarkdownForReconcile(markdown, {
        htmlSuperscriptLinkContext: createLinkContext(),
        imageResolverContext: { filePath: '' }
      })
    ).markdown
  })
}

it.each([
  ['0.', '0. a\n\n   ```\n   x\n     y\n   ```', ['x\n  y']],
  ['1)', '1) a\n\n   ```\n   x\n     y\n   ```', ['x\n  y']],
  ['10.', '10. a\n\n    ```\n    x\n      y\n    ```', ['x\n  y']],
  ['100.', '100. a\n\n     ```\n     x\n       y\n     ```', ['x\n  y']],
  ['wide marker gap', '1.   a\n\n     ```\n     x\n       y\n     ```', ['x\n  y']],
  ['widest marker gap', '1.    a\n\n      ```\n      x\n      ```\n2. b', ['x']],
  ['tight tilde with backticks', '1. a\n   ~~~js `t`\n   x\n   ```\n   ~~~', ['x\n```']],
  ['longer fence', '1. a\n\n   ````\n   ```\n   x\n   ```\n   ````', ['```\nx\n```']],
  ['four spaces', '1. a\n\n    ```\n    x\n      y\n    ```\n\n2. b', ['x\n  y']],
  ['three extra after 0)', '0) a\n      ~~~\n      x\n        y\n      ~~~', ['x\n  y']],
  ['one extra after 10.', '10. a\n\n     ```\n     x\n       y\n     ```', ['x\n  y']],
  ['extra after a wide gap', '100.  a\n\n        ```\n        x\n        ```', ['x']],
  ['extra with a shallower close', '1. a\n\n    ```\n    x\n      y\n   ```\n\n2. b', ['x\n  y']],
  ['extra with a shallower line', '1. a\n\n     ```\n   x\n       y\n     ```', ['x\n  y']],
  [
    'extra on a nested item',
    '1. a\n   1. b\n\n       ```\n       x\n         y\n       ```',
    ['x\n  y']
  ],
  ['tab in code', '1. a\n\n   ```\n   \tx\n   y\n   ```', ['\tx\ny']],
  ['tab margin', '1. a\n\n\t```\n\tx\n\ty\n\t```', ['x\ny']],
  ['blank code line', '1. a\n\n   ```\n   x\n\n     y\n   ```', ['x\n\n  y']],
  ['CRLF', '1. a\r\n\r\n   ```\r\n   x\r\n     y\r\n   ```\r\n\r\n2. b', ['x\n  y']],
  ['unclosed', '1. a\n\n   ```\n   x\n     y\n2. b', ['x\n  y']],
  ['quoted list', '> 1. a\n>\n>    ```\n>    x\n>      y\n>    ```', ['x\n  y']],
  ['list in a bullet', '- p\n  1. a\n\n     ```\n     x\n       y\n     ```', ['x\n  y']],
  [
    'both list levels',
    '1. a\n\n   ```\n   x\n   ```\n\n   1. b\n\n      ```\n      y\n        z\n      ```\n2. c',
    ['x', 'y\n  z']
  ],
  [
    'code before tasks',
    '1. a\n\n   ```\n   x\n   ```\n\n   - [ ] t\n   - [x] u\n\n     ```\n     y\n     ```',
    ['x', 'y']
  ],
  ['code after a quote', '1. a\n\n   > q\n\n   ```\n   x\n     y\n   ```', ['x\n  y']],
  ['code in a bullet', '1. a\n   - b\n\n     ```\n     x\n       y\n     ```', ['x\n  y']]
])('keeps ordered-item code exact when saved and reopened: %s', (_name, source, code) => {
  expect(codeOf(source)).toEqual(code)
  const saved = reopen(source)
  expect(codeOf(saved)).toEqual(code)
  expect(codeOf(reopen(saved))).toEqual(code)
  expect(reopen(saved)).toBe(saved)
})

it.each(['\n', '\r\n'])('keeps source style across two saved edits (eol %j)', (eol) => {
  const source =
    '1. alpha\n\n   ```js\n   call()\n     more\n   ```\n\n2. beta [l](x.md)\n\nafter\n'.replaceAll(
      '\n',
      eol
    )
  for (const anchor of ['alpha', 'call', 'beta']) {
    const once = insertAfterAndSave(source, anchor, 'Z')
    expect(once).toBe(source.replace(anchor, `${anchor}Z`))
    expect(insertAfterAndSave(once, anchor, 'Z')).toBe(source.replace(anchor, `${anchor}ZZ`))
  }
  const added = insertAfterAndSave(source, 'call()', '\nnew()')
  expect(added).toBe(source.replace('call()', `call()${eol}   new()`))
  expect(insertAfterAndSave(added, 'new()', '\nlast()')).toBe(
    source.replace('call()', `call()${eol}   new()${eol}   last()`)
  )
})

it('keeps code relative when the first edit adds a line to a four-space fence', () => {
  const source = '1. alpha\n\n    ```js\n    call()\n      more\n    ```\n\n2. beta\n'
  const saved = insertAfterAndSave(source, 'call()', '\nnew()')
  expect(codeOf(saved)).toEqual(['call()\nnew()\n  more'])
  expect(codeOf(insertAfterAndSave(saved, 'new()', '\nlast()'))).toEqual([
    'call()\nnew()\nlast()\n  more'
  ])
})

it.each([
  ['inner bullet owns the fence', '1. - a\n\n     ```\n     x\n     ```'],
  ['inner task owns the fence', '1. - [ ] a\n\n     ```\n     x\n     ```'],
  ['four columns past the content', '1. a\n\n       ```\n       x\n       ```'],
  ['line too deep to close the fence', '1. a\n\n    ```\n    x\n       ```\n    y\n    ```'],
  ['item-like code line', '1. a\n\n    ```\n    x\n    1. y\n    ```']
])('leaves fences it cannot place to the base tokenizer: %s', (_name, source) => {
  const blocksFrom = (tokenizer: typeof RichMarkdownOrderedList.config.markdownTokenizer) => {
    const blocks: string[] = []
    tokenizer?.tokenize(source, [], {
      inlineTokens: () => [],
      blockTokens: (text) => {
        blocks.push(text)
        return []
      }
    })
    return blocks
  }
  const blocks = blocksFrom(RichMarkdownOrderedList.config.markdownTokenizer)
  expect(blocks.length).toBeGreaterThan(0)
  expect(blocks).toEqual(blocksFrom(OrderedList.config.markdownTokenizer))
})

it('reports the original source as raw at every ordered level', () => {
  const nested = '   1. b\n\n      ```\n      y\n      ```'
  const first = '1. a\n\n   ```\n   x\n   ```\n'
  const last = '2.  c\n      ~~~\n      z\n      ~~~\n'
  const source = [first, nested, last, 'after\n'].join('\n')
  const blocks: string[] = []
  const token = RichMarkdownOrderedList.config.markdownTokenizer?.tokenize(source, [], {
    inlineTokens: () => [],
    blockTokens: (text) => {
      blocks.push(text)
      return [{ type: 'code', raw: text }]
    }
  })
  if (!token) {
    throw new Error('Expected an ordered list token')
  }

  expect(blocks).toEqual(['```\nx\n```', '```\ny\n```', '~~~\nz\n~~~'])
  expect(token.raw).toBe([first, nested, last].join('\n'))
  expect(token.items?.map((item) => item.raw)).toEqual([first, last])
  const nestedList = token.items?.[0].tokens?.at(-1)
  expect(nestedList?.raw).toBe(nested)
  expect(nestedList?.items?.map((item) => item.raw)).toEqual([nested])
})
