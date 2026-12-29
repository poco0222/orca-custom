// @vitest-environment happy-dom
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import 'monaco-editor/esm/vs/editor/contrib/clipboard/browser/clipboard.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { stubCanvasMeasureText } from '@/test-support/monaco/canvas-measure-text-stub'
import { runOrcaContextMenuPaste } from './monaco-context-menu-paste'

// Over the 64 KiB threshold, so the paste is written in chunks with a pause after each.
const LARGE = 'pasted line\n'.repeat(12_000)

let model: monaco.editor.ITextModel
let editorInstance: monaco.editor.IStandaloneCodeEditor
const onCancelled = vi.fn()

beforeEach(() => {
  stubCanvasMeasureText()
  model = monaco.editor.createModel('alpha\nbeta\ngamma', 'plaintext')
  const container = document.body.appendChild(document.createElement('div'))
  editorInstance = monaco.editor.create(container, {
    model,
    minimap: { enabled: false },
    overviewRulerLanes: 0
  })
  vi.spyOn(editorInstance, 'hasTextFocus').mockReturnValue(true)
})

afterEach(() => {
  editorInstance.dispose()
  model.dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  onCancelled.mockClear()
})

function paste(
  readClipboardText: () => Promise<string>
): ReturnType<typeof runOrcaContextMenuPaste> {
  return runOrcaContextMenuPaste({
    getFocusedEditor: () => editorInstance,
    readClipboardText,
    getClipboardMetadata: () => null,
    emptySelectionClipboardOptionId: monaco.editor.EditorOption.emptySelectionClipboard,
    readOnlyOptionId: monaco.editor.EditorOption.readOnly,
    onCancelled
  })
}

/** Runs `act` in a task of its own as soon as the paste has written its first chunk. */
function afterFirstChunk(act: () => void): void {
  const listener = model.onDidChangeContent(() => {
    listener.dispose()
    setTimeout(act, 0)
  })
}

it('writes a large paste over the selection as one undo step', async () => {
  editorInstance.setSelection(new monaco.Range(2, 1, 2, 5))

  await expect(paste(async () => LARGE)).resolves.toEqual({ status: 'pasted', mode: 'chunked' })
  expect(model.getValue() === `alpha\n${LARGE}\ngamma`).toBe(true)

  await model.undo()
  expect(model.getValue()).toBe('alpha\nbeta\ngamma')
  expect(onCancelled).not.toHaveBeenCalled()
})

it('stops a large paste when the selection moves, leaving the new selection alone', async () => {
  editorInstance.setPosition({ lineNumber: 1, column: 1 })
  afterFirstChunk(() => {
    const last = model.getLineCount()
    editorInstance.setSelection(new monaco.Range(last, 1, last, 6))
  })

  await expect(paste(async () => LARGE)).resolves.toEqual({ status: 'noop', reason: 'target-lost' })
  expect(model.getValue().endsWith('alpha\nbeta\ngamma')).toBe(true)
  expect(onCancelled).toHaveBeenCalledWith({ partial: true })
})

it('stops a large paste when the text is edited elsewhere, keeping that edit', async () => {
  editorInstance.setPosition({ lineNumber: 1, column: 1 })
  afterFirstChunk(() => {
    const last = model.getLineCount()
    editorInstance.pushUndoStop()
    model.pushEditOperations(
      null,
      [{ range: new monaco.Range(last, 6, last, 6), text: '!' }],
      () => null
    )
  })

  await expect(paste(async () => LARGE)).resolves.toEqual({ status: 'noop', reason: 'target-lost' })
  expect(model.getValue().endsWith('alpha\nbeta\ngamma!')).toBe(true)
  expect(model.getValueLength()).toBeLessThan(LARGE.length)
})

it.each([
  ['small', 'text'],
  ['large', LARGE]
])(
  'does not write a %s paste when the selection moves during the clipboard read',
  async (_, text) => {
    editorInstance.setPosition({ lineNumber: 1, column: 1 })

    await expect(
      paste(async () => {
        editorInstance.setSelection(new monaco.Range(3, 1, 3, 6))
        return text
      })
    ).resolves.toEqual({ status: 'noop', reason: 'target-lost' })
    expect(model.getValue()).toBe('alpha\nbeta\ngamma')
    expect(onCancelled).toHaveBeenCalledWith({ partial: false })
  }
)

it('writes a large paste at every cursor', async () => {
  editorInstance.setSelections([new monaco.Selection(1, 1, 1, 6), new monaco.Selection(3, 1, 3, 6)])

  await expect(paste(async () => LARGE)).resolves.toEqual({ status: 'pasted', mode: 'native' })
  expect(model.getValue() === `${LARGE}\nbeta\n${LARGE}`).toBe(true)
})
