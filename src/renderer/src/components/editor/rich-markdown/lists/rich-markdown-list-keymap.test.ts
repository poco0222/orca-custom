// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { createRichMarkdownEditorCodec } from '../document/rich-markdown-source-transport'
import { createRichMarkdownExtensions } from '../schema/rich-markdown-extensions'

it('leaves no Delete for the browser once a list join has moved text to the cursor', () => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: createRichMarkdownExtensions({ codec: createRichMarkdownEditorCodec() }),
    content: '- a\n  - nested\n\n  ```\n  code\n  ```\n- b',
    contentType: 'markdown'
  })
  try {
    let end = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.text === 'nested') {
        end = pos + node.nodeSize
      }
    })
    editor.commands.setTextSelection(end)
    const event = new KeyboardEvent('keydown', { key: 'Delete' })
    const handled = editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event))

    expect(editor.state.selection.$from.parent.textContent).toBe('nestedcode')
    expect(handled).toBe(true)
  } finally {
    editor.destroy()
  }
})
