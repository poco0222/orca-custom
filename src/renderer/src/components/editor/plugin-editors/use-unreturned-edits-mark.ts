import { useEffect, useLayoutEffect, useMemo } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store/index'
import { editorBufferSiblingViewIds } from '@/store/slices/editor/buffers/editor-buffer-views'
import {
  hasEditorBytesDraft,
  holdEditorBytesEdits,
  releaseEditorBytesEdits
} from '../save/bytes/editor-bytes-documents'

type UnreturnedEditsMark = {
  /** The frame may hold edits the buffer lacks. */
  mark: () => void
  /** An edit arrived; its own handler decides whether the tab is dirty. */
  edited: () => void
  /** The buffer has everything the frame held. */
  clear: () => void
  /** A plugin update may rename its editor under a frame that still owes edits. */
  rename: (title: string) => void
  mounted: () => () => void
}

function createUnreturnedEditsMark(fileId: string, isBinary: boolean): UnreturnedEditsMark {
  const view = Symbol('plugin custom editor')
  let owed = false
  // Only a tab this frame made dirty is made clean again.
  let marked = false
  let live = false
  let title = ''
  const openFile = () => useAppStore.getState().openFiles.find((file) => file.id === fileId)

  const reportLost = (): void => {
    if (openFile()) {
      toast.warning(changesNotReturnedText(title), {
        id: `editor-changes-not-returned:${fileId}`
      })
    }
  }
  const edited = (): void => {
    if (marked && isBinary) {
      releaseEditorBytesEdits(fileId, view)
    }
    owed = false
    marked = false
  }
  const clear = (): void => {
    const madeDirty = marked
    edited()
    if (!madeDirty) {
      return
    }
    const state = useAppStore.getState()
    const hasDraft = isBinary
      ? hasEditorBytesDraft(fileId)
      : [fileId, ...editorBufferSiblingViewIds(state, fileId)].some(
          (id) => state.editorDrafts[id] !== undefined
        )
    if (!hasDraft) {
      state.markFileDirty(fileId, false)
    }
  }
  return {
    mark() {
      if (!live) {
        reportLost()
        return
      }
      const file = openFile()
      if (!file || file.readOnly) {
        return
      }
      owed = true
      if (file.isDirty) {
        return
      }
      // Why a hold for bytes: a dirty tab without a draft or a holder would save as empty text.
      marked = isBinary ? holdEditorBytesEdits(fileId, view) : true
      if (!isBinary) {
        useAppStore.getState().markFileDirty(fileId, true)
      }
    },
    edited,
    clear,
    rename(next) {
      title = next
    },
    mounted() {
      live = true
      return () => {
        live = false
        if (owed) {
          reportLost()
        }
        clear()
      }
    }
  }
}

export function changesNotReturnedText(title: string): string {
  return translate(
    'auto.components.editor.PluginCustomEditorFrame.changesNotReturned',
    '{{value0}} closed before handing over its latest changes. Orca kept the last ones it received.',
    { value0: title }
  )
}

/** Keeps the tab dirty while its frame owes Orca edits, so closing the tab asks first. */
export function useUnreturnedEditsMark(
  fileId: string,
  isBinary: boolean,
  title: string
): UnreturnedEditsMark {
  const mark = useMemo(() => createUnreturnedEditsMark(fileId, isBinary), [fileId, isBinary])
  // Why not a memo dep: a rename must keep this mark, which knows what the frame still owes.
  useLayoutEffect(() => mark.rename(title), [mark, title])
  useEffect(() => mark.mounted(), [mark])
  return mark
}
