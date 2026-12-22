// @vitest-environment happy-dom

import { cleanup, renderHook } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import { afterEach, expect, it, vi } from 'vitest'
import { createRichMarkdownEditorCodec } from '@/components/editor/rich-markdown/document/rich-markdown-source-transport'
import {
  createGitHubMarkdownExtensions,
  useGitHubMarkdownSourceReport
} from './use-github-markdown-source-report'

afterEach(cleanup)

it('reports no edit while loading, and reports again even after a load that failed', () => {
  const editor = new Editor({
    extensions: createGitHubMarkdownExtensions(createRichMarkdownEditorCodec()),
    content: 'Text',
    contentType: 'markdown'
  })
  const onChange = vi.fn()
  const { result } = renderHook(() =>
    useGitHubMarkdownSourceReport({ current: editor }, { current: onChange }, 'Text')
  )

  result.current.load(editor, 'Text', () => result.current.reportEdit(editor))
  expect(onChange).not.toHaveBeenCalled()

  expect(() =>
    result.current.load(editor, 'Text', () => {
      throw new Error('bad document')
    })
  ).toThrow('bad document')
  result.current.reportEdit(editor)
  expect(onChange).toHaveBeenCalledExactlyOnceWith('Text')
  editor.destroy()
})
