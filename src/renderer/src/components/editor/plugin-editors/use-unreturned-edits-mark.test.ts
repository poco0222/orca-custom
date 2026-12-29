// @vitest-environment happy-dom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useAppStore } from '@/store/index'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import { hasEditorBytesDraft } from '../save/bytes/editor-bytes-documents'
import { useUnreturnedEditsMark } from './use-unreturned-edits-mark'

const file: OpenFile = {
  id: '/repo/book.xlsx',
  filePath: '/repo/book.xlsx',
  relativePath: 'book.xlsx',
  worktreeId: 'wt',
  language: 'plaintext',
  mode: 'edit',
  isDirty: false,
  runtimeEnvironmentId: null
}

const isDirty = () => useAppStore.getState().openFiles[0]?.isDirty

afterEach(() => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('edits a custom editor frame has not returned', () => {
  it('never leaves a bytes tab dirty without a holder, which would save it as empty text', () => {
    useAppStore.setState({ openFiles: [file] })
    const { result, unmount } = renderHook(() => useUnreturnedEditsMark(file.id, true, 'Sheets'))
    result.current.mark()
    expect([isDirty(), hasEditorBytesDraft(file.id)]).toEqual([true, true])
    unmount()
    expect([isDirty(), hasEditorBytesDraft(file.id)]).toEqual([false, false])
  })

  it('keeps a tab dirty for the draft it already has', () => {
    useAppStore.setState({ openFiles: [file] })
    const { result } = renderHook(() => useUnreturnedEditsMark(file.id, false, 'Sketch'))
    result.current.mark()
    useAppStore.getState().setEditorDraft(file.id, 'typed elsewhere')
    result.current.clear()
    expect(isDirty()).toBe(true)
  })
})
