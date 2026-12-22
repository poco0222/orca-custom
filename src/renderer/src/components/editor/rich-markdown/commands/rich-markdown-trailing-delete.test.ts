// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/react'

import { createRichMarkdownEditorCodec } from '../document/rich-markdown-source-transport'
import { encodeRawMarkdownHtmlForRichEditor } from '../raw-source/raw-markdown-html'
import { createRichMarkdownExtensions } from '../schema/rich-markdown-extensions'
import { createRichMarkdownKeyHandler } from './rich-markdown-key-handler'
import type { KeyHandlerContext } from './rich-markdown-key-handler-context'

const noop = (): void => {}
const DELETE: KeyboardEventInit = { key: 'Delete', code: 'Delete', keyCode: 46 }
const CTRL_D: KeyboardEventInit = { key: 'd', code: 'KeyD', keyCode: 68, ctrlKey: true }
const cleanups: (() => void)[] = []

function mount(source: string, { isMac = true } = {}) {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(isMac ? 'MacIntel' : 'Win32')
  const root = document.createElement('div')
  document.body.appendChild(root)
  const codec = createRichMarkdownEditorCodec()
  const editorRef: KeyHandlerContext['editorRef'] = { current: null }
  const ctx: KeyHandlerContext = {
    isMac,
    editorRef,
    rootRef: { current: root },
    lastCommittedMarkdownRef: { current: '' },
    originalSourceRef: { current: '' },
    baseCanonicalRef: { current: '' },
    reconcileRoundTripRef: { current: () => null },
    onContentChangeRef: { current: noop },
    onSaveRef: { current: noop },
    isEditingLinkRef: { current: false },
    slashMenuRef: { current: null },
    filteredSlashCommandsRef: { current: [] },
    selectedCommandIndexRef: { current: 0 },
    docLinkMenuRef: { current: null },
    filteredDocLinkRowsRef: { current: [] },
    selectedDocLinkIndexRef: { current: 0 },
    handleLocalImagePickRef: { current: noop },
    handleEmojiPickRef: { current: noop },
    typedEmptyOrderedListMarkerRef: { current: false },
    flushPendingSerialization: () => false,
    openSearchRef: { current: noop },
    openAnnotationPopoverRef: { current: () => false },
    setIsEditingLink: noop,
    setLinkBubble: noop,
    setSelectedCommandIndex: noop,
    setSelectedDocLinkIndex: noop,
    setSlashMenu: noop,
    setDocLinkMenu: noop,
    linkBubbleOwnerId: 'test',
    htmlSuperscriptLinkContext: {
      getSnapshot: () => {
        throw new Error('unused')
      },
      subscribe: () => noop,
      update: noop
    }
  }
  const editor = new Editor({
    element: root,
    extensions: createRichMarkdownExtensions({ codec }),
    content: encodeRawMarkdownHtmlForRichEditor(source, codec),
    contentType: 'markdown',
    editorProps: { handleKeyDown: createRichMarkdownKeyHandler(ctx) }
  })
  editorRef.current = editor
  cleanups.push(() => {
    editor.destroy()
    root.remove()
  })
  return editor
}

function caretAfter(editor: Editor, text: string): void {
  let end = -1
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text?.includes(text)) {
      end = pos + node.text.indexOf(text) + text.length
    }
  })
  expect(end).toBeGreaterThan(0)
  editor.commands.setTextSelection(end)
}

// Real key events keep Tiptap's own keymap in play when the handler declines.
function press(editor: Editor, init: KeyboardEventInit): boolean {
  const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true })
  editor.view.dom.dispatchEvent(event)
  return event.defaultPrevented
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
  vi.restoreAllMocks()
})

describe('forward delete before the synthetic trailing paragraph', () => {
  it.each([
    ['quote', '> END'],
    ['bullet list', '- one\n- END'],
    ['task list', '- [ ] END'],
    ['nested list', '- one\n  - END'],
    ['list in a quote', '> - END'],
    ['code block', '```js\nEND\n```'],
    ['table', '| a |\n| --- |\n| END |']
  ])('keeps a final %s unchanged', (_name, source) => {
    for (const key of [
      DELETE,
      CTRL_D,
      { ...CTRL_D, key: 'в' },
      { ...CTRL_D, key: 'D', modifierCapsLock: true }
    ]) {
      const editor = mount(source)
      caretAfter(editor, 'END')
      const doc = editor.getJSON()
      const markdown = editor.getMarkdown()
      const caret = editor.state.selection.from
      expect(editor.state.doc.lastChild?.childCount).toBe(0)

      // Check each press: a second Delete can undo the damage of the first.
      for (let presses = 0; presses < 2; presses += 1) {
        expect(press(editor, key)).toBe(true)
        expect(editor.getJSON()).toEqual(doc)
        expect(editor.getMarkdown()).toBe(markdown)
        expect(editor.state.selection.from).toBe(caret)
      }
    }
  })

  it('keeps the document on Windows and Linux Delete without claiming their Ctrl+D', () => {
    const editor = mount('> END', { isMac: false })
    caretAfter(editor, 'END')
    const doc = editor.getJSON()
    expect(press(editor, DELETE)).toBe(true)
    expect(press(editor, CTRL_D)).toBe(false)
    expect(editor.getJSON()).toEqual(doc)
  })

  it.each([
    ['Delete', DELETE],
    ['Ctrl+D', CTRL_D]
  ])('still joins a paragraph the user typed below a quote with %s', (_name, key) => {
    const editor = mount('> END')
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, 'real')
    caretAfter(editor, 'END')
    press(editor, key)
    expect(editor.getMarkdown().trim()).toBe('> ENDreal')
  })

  it('still joins following list items with Delete', () => {
    const editor = mount('- one\n- END')
    caretAfter(editor, 'one')
    press(editor, DELETE)
    expect(editor.getMarkdown().trim()).toBe('- oneEND')
  })

  it.each([
    ['Delete', DELETE],
    ['Ctrl+D', CTRL_D]
  ])('still deletes a selection at the end with %s', (_name, key) => {
    const selected = mount('> END')
    caretAfter(selected, 'END')
    const end = selected.state.selection.from
    selected.commands.setTextSelection({ from: end - 2, to: end })
    press(selected, key)
    expect(selected.getMarkdown().trim()).toBe('> E')
  })

  it('still removes an authored blank paragraph after prose', () => {
    const editor = mount('END')
    editor.commands.insertContentAt(editor.state.doc.content.size, { type: 'paragraph' })
    caretAfter(editor, 'END')
    expect(editor.state.doc.childCount).toBe(2)
    expect(press(editor, DELETE)).toBe(true)
    expect(editor.state.doc.childCount).toBe(1)
  })

  it('leaves keys owned by an active IME composition alone', () => {
    for (const key of [DELETE, CTRL_D]) {
      const editor = mount('> END')
      caretAfter(editor, 'END')
      const doc = editor.getJSON()
      const handles = (init: KeyboardEventInit) =>
        editor.view.someProp('handleKeyDown')?.(editor.view, new KeyboardEvent('keydown', init))
      expect(handles({ ...key, isComposing: true })).toBe(false)
      expect(handles({ ...key, keyCode: 229 })).toBe(false)
      editor.view.dom.dispatchEvent(new CompositionEvent('compositionstart'))
      expect(editor.view.composing).toBe(true)
      expect(handles(key)).toBe(false)
      expect(editor.getJSON()).toEqual(doc)
    }
  })
})
