import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import type { Editor } from '@tiptap/react'
import { createRichMarkdownExtensions } from '@/components/editor/rich-markdown/schema/rich-markdown-extensions'
import type { RichMarkdownEditorCodec } from '@/components/editor/rich-markdown/document/rich-markdown-source-transport'
import { reserializeRichMarkdown } from '@/components/editor/rich-markdown/document/rich-markdown-reconcile-serializer'
import { reconcileRichMarkdownEdit } from '@/components/editor/rich-markdown/document/rich-markdown-serialization-commit'
import { normalizeSoftBreaks } from '@/components/editor/rich-markdown/schema/rich-markdown-normalize'

const RECONCILE_DELAY_MS = 300

export const createGitHubMarkdownExtensions = (codec: RichMarkdownEditorCodec) =>
  createRichMarkdownExtensions({ codec, allowBase64Images: false, imageErrorLink: true })

const roundTrip = (markdown: string): string | null =>
  reserializeRichMarkdown(markdown, {
    createExtensions: createGitHubMarkdownExtensions,
    normalize: normalizeSoftBreaks
  })

/** Loading is not an edit; reporting it would rewrite an untouched description. */
function whileLoading(loadingRef: RefObject<boolean>, load: () => void): void {
  loadingRef.current = true
  try {
    load()
  } finally {
    loadingRef.current = false
  }
}

/** Reports edits upward without rewriting the parts of the loaded Markdown the user left alone. */
export function useGitHubMarkdownSourceReport(
  editorRef: RefObject<Editor | null>,
  onChangeRef: RefObject<(value: string) => void>,
  initialValue: string
) {
  const lastSyncedMarkdownRef = useRef(initialValue)
  const loadedRef = useRef({ source: initialValue, canonical: initialValue })
  const loadingRef = useRef(false)
  const timerRef = useRef<number | null>(null)

  const cancelPending = useCallback((): boolean => {
    if (timerRef.current === null) {
      return false
    }
    window.clearTimeout(timerRef.current)
    timerRef.current = null
    return true
  }, [])

  const report = useCallback(
    (markdown: string): void => {
      lastSyncedMarkdownRef.current = markdown
      onChangeRef.current(markdown)
    },
    [onChangeRef]
  )

  const flushReport = useCallback((): void => {
    const editor = editorRef.current
    if (!cancelPending() || !editor || editor.isDestroyed) {
      return
    }
    const markdown = reconcileRichMarkdownEdit(
      editor,
      loadedRef.current,
      editor.getMarkdown(),
      roundTrip
    )
    if (markdown !== lastSyncedMarkdownRef.current) {
      report(markdown)
    }
  }, [cancelPending, editorRef, report])

  /** The parent must hold the final text before its submit handler reads it. */
  const flushReportSync = useCallback((): void => flushSync(flushReport), [flushReport])

  const reportEdit = useCallback(
    (editor: Editor): void => {
      if (loadingRef.current) {
        return
      }
      cancelPending()
      const markdown = editor.getMarkdown()
      const { source, canonical } = loadedRef.current
      if (markdown === canonical) {
        report(source)
        return
      }
      report(markdown)
      // Reconciling reparses the whole document, too slow for every keystroke.
      if (source !== canonical) {
        timerRef.current = window.setTimeout(flushReport, RECONCILE_DELAY_MS)
      }
    },
    [cancelPending, flushReport, report]
  )

  /** Makes `source` the text later edits are compared with; `apply` puts it in the editor unless it is already there. */
  const load = useCallback(
    (editor: Editor, source: string, apply?: () => void): void => {
      cancelPending()
      whileLoading(loadingRef, () => {
        apply?.()
        normalizeSoftBreaks(editor)
      })
      lastSyncedMarkdownRef.current = source
      loadedRef.current = { source: source.trim() ? source : '', canonical: editor.getMarkdown() }
    },
    [cancelPending]
  )

  useEffect(() => () => void cancelPending(), [cancelPending])

  return { lastSyncedMarkdownRef, reportEdit, flushReport, flushReportSync, load }
}
