import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import {
  useCustomEditorViewStore,
  type ActivePluginCustomEditor
} from '@/store/plugins/file-editors/plugin-custom-editors'
import { PLUGIN_PANEL_FRAME_NAME_PREFIX } from '../../../../../shared/plugins/frames/plugin-frame-bridge'
import { CUSTOM_EDITOR_LARGE_DOCUMENT_BYTES } from '../../../../../shared/plugins/frames/plugin-custom-editor-bridge'
import { fillPluginPanelShell } from '../../plugins/frames/plugin-panel-design-token-css'
import {
  PluginFrameView,
  pluginFrameWindowOf,
  usablePluginFrameGuest,
  type PluginFrameElement
} from '../../plugins/frames/plugin-frame-element'
import { usePluginFrameHost } from '../../plugins/frames/use-plugin-frame-host'
import { usePluginFrameEntry } from '../../plugins/frames/use-plugin-frame-entry'
import { editorShortcutMatches } from '../commands/editor-shortcuts'
import {
  countCustomEditorMergingView,
  useCustomEditorOutsideMerge
} from './use-custom-editor-outside-merge'
import { registerEditorFrameFlush } from '../save/flush/editor-pending-flush'
import { useCustomEditorReloadFlush } from './use-custom-editor-reload-flush'
import { changesNotReturnedText, useUnreturnedEditsMark } from './use-unreturned-edits-mark'
import { Button } from '../../ui/button'
import { PluginEditorNeedsDesktopNotice } from './PluginEditorNeedsDesktopNotice'
import {
  usePluginEditorCaptureReport,
  usePluginEditorCaptureView
} from './plugin-editor-capture-status'
import { createCustomEditorHost } from './plugin-custom-editor-host'
import type {
  CustomEditorBinaryDocument,
  CustomEditorEditRefusal
} from './plugin-custom-editor-host-types'

type PluginCustomEditorFrameProps = {
  editor: ActivePluginCustomEditor
  /** The tab's file id; every save of it first flushes this frame. */
  fileId: string
  content: string
  readOnly: boolean
  onContentChange: (content: string) => void
  onSave: (content: string) => Promise<boolean>
  /** Set for a binary editor: its bytes once loaded (null before). Text props are then unused. */
  binaryDocument?: CustomEditorBinaryDocument | null
  onBytesChange?: (document: CustomEditorBinaryDocument) => void
}

function FrameMessage({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
      {children}
    </div>
  )
}

/** A plugin's sandboxed editor for the open file. It only exchanges the document with this tab. */
export default function PluginCustomEditorFrame({
  editor,
  fileId,
  content,
  readOnly,
  onContentChange,
  onSave,
  binaryDocument,
  onBytesChange
}: PluginCustomEditorFrameProps): React.JSX.Element {
  const t = useTranslate()
  const [refusal, setRefusal] = useState<CustomEditorEditRefusal | null>(null)
  const [saveBlocked, setSaveBlocked] = useState(false)
  const [changesLost, setChangesLost] = useState(false)
  const frameRef = useRef<PluginFrameElement | null>(null)
  // Why random: window.name is readable inside the frame, so it must not carry the file's path.
  const [frameName] = useState(
    () => `${PLUGIN_PANEL_FRAME_NAME_PREFIX}editor:${createBrowserUuid()}`
  )
  // Why refs: the host is built once per frame; props change on every keystroke.
  const latestRef = useRef({
    content,
    readOnly,
    onContentChange,
    onSave,
    binaryDocument,
    onBytesChange
  })
  useLayoutEffect(() => {
    latestRef.current = {
      content,
      readOnly,
      onContentChange,
      onSave,
      binaryDocument,
      onBytesChange
    }
  })
  const isBinary = binaryDocument !== undefined
  const unreturned = useUnreturnedEditsMark(fileId, isBinary, editor.title)
  // Why code units for text: a byte count would re-encode the whole document on every edit.
  const isLarge =
    (binaryDocument?.bytes.byteLength ?? content.length) > CUSTOM_EDITOR_LARGE_DOCUMENT_BYTES

  const {
    entry: liveEntry,
    markUnresponsive,
    remountGone
  } = usePluginFrameEntry('editor', editor.pluginKey, editor.id)
  const progressRef = useRef<(step: 'delivered' | 'subscribed') => void>(() => {})
  const mergingRef = useRef<(merging: boolean) => void>(() => {})
  const countedRef = useRef(false)

  const host = useMemo(() => {
    const noteEdit = (): void => {
      setRefusal(null)
      setSaveBlocked(false)
      setChangesLost(false)
      unreturned.edited()
    }
    const created = createCustomEditorHost({
      getFrameWindow: () => pluginFrameWindowOf(frameRef.current),
      getDocument: () => ({
        text: latestRef.current.content,
        readOnly: latestRef.current.readOnly
      }),
      ...(isBinary ? { getBinaryDocument: () => latestRef.current.binaryDocument ?? null } : {}),
      onEdit: (text) => {
        noteEdit()
        latestRef.current.onContentChange(text)
      },
      onBytesEdit: (document) => {
        noteEdit()
        latestRef.current.onBytesChange?.(document)
      },
      onEditRefused: setRefusal,
      onUnappliedEdit: (state) => {
        if (state !== null) {
          unreturned.mark()
        }
      },
      onFrameProgress: (step) => progressRef.current(step),
      onMergesOutside: () => mergingRef.current(true),
      onKeyChord: (chord, context) => {
        const event = new KeyboardEvent('keydown', chord)
        // Why: chords are posted by frame code, so only one riding real user input may save.
        if (
          latestRef.current.readOnly ||
          !context.userActivation ||
          !editorShortcutMatches('editor.save', event)
        ) {
          return
        }
        // The save pipeline flushes this frame first; see registerEditorFrameFlush below.
        void latestRef.current.onSave(created.currentText())
      }
    })
    return created
  }, [isBinary, unreturned])

  const flushHost = useCallback(async () => {
    const flushed = await host.flush()
    setSaveBlocked(!flushed)
    if (flushed) {
      unreturned.clear()
    } else {
      unreturned.mark()
    }
    return flushed
  }, [host, unreturned])
  const reload = useCustomEditorReloadFlush(liveEntry, flushHost)
  const { entry, flush: flushFrame } = reload
  const { captureLoad, captureSize } = usePluginEditorCaptureView(fileId)
  const frameKey =
    entry.status === 'ready' ? `${editor.key}:${entry.revision}:${captureLoad}` : null
  const guest = usablePluginFrameGuest(entry.status === 'ready' ? entry.guest : undefined)
  const entryHtml = entry.status === 'ready' && !guest ? entry.html : null
  // Why memoized: a new srcdoc reloads the frame; theme changes arrive as messages instead.
  const frameDocument = useMemo(
    () => (entryHtml === null ? null : fillPluginPanelShell(entryHtml)),
    [entryHtml]
  )

  const reportProgress = usePluginEditorCaptureReport(
    fileId,
    entry.status,
    guest?.url ?? null,
    frameKey
  )
  useLayoutEffect(() => {
    progressRef.current = reportProgress
    // Counts this view once while its session merges; text editors only.
    mergingRef.current = (merging) => {
      if (!isBinary && merging !== countedRef.current) {
        countedRef.current = merging
        countCustomEditorMergingView(fileId, merging ? 1 : -1)
      }
    }
  })
  useCustomEditorOutsideMerge(isBinary ? undefined : fileId, host, content)

  const reloadWithoutEdits = (): void => {
    setSaveBlocked(false)
    unreturned.clear()
    reload.release()
  }
  /** Drops a frame that can no longer answer; true when a newer entry takes its place. */
  const dropDeadFrame = (): boolean => {
    if (host.mayHoldEdits()) {
      setChangesLost(true)
    }
    host.reset()
    reload.release()
    return reload.waiting && liveEntry.status === 'ready'
  }
  const { onFrameLoad } = usePluginFrameHost({
    surface: 'editor',
    frameRef,
    frameKey,
    sessionToken: entry.status === 'ready' ? entry.sessionToken : null,
    editor: host.channel,
    onUnresponsive: () => {
      if (!dropDeadFrame()) {
        markUnresponsive()
      }
    },
    onGuestGone: () => {
      if (!dropDeadFrame()) {
        remountGone()
      }
    }
  })

  useEffect(() => {
    if (!frameKey) {
      return
    }
    return () => {
      host.reset()
      mergingRef.current(false)
    }
  }, [frameKey, host])

  useEffect(() => {
    host.syncDocument()
  }, [content, readOnly, binaryDocument, host])

  useEffect(() => registerEditorFrameFlush(fileId, flushFrame), [fileId, flushFrame])

  if (entry.status === 'loading') {
    return (
      <FrameMessage>
        {t('auto.components.editor.PluginCustomEditorFrame.loading', 'Loading editor…')}
      </FrameMessage>
    )
  }
  if (entry.status === 'unresponsive') {
    return (
      <FrameMessage>
        {t(
          'auto.components.editor.PluginCustomEditorFrame.unresponsive',
          '{{value0}} stopped responding. Switch to Source to keep editing.',
          { value0: editor.title }
        )}
        {changesLost ? <> {changesNotReturnedText(editor.title)}</> : null}
      </FrameMessage>
    )
  }
  // An isolated-only editor never runs in the srcdoc fallback main hands back without a guest.
  if (entry.status === 'ready' && !guest && editor.frame === 'isolated') {
    return (
      <PluginEditorNeedsDesktopNotice
        title={editor.title}
        onOpenSource={() => useCustomEditorViewStore.getState().setChoice(fileId, 'source')}
      />
    )
  }
  if (entry.status === 'error') {
    return (
      <FrameMessage>
        {t(
          'auto.components.editor.PluginCustomEditorFrame.loadFailed',
          '{{value0}} could not be loaded. Switch to Source to edit this file.',
          { value0: editor.title }
        )}
      </FrameMessage>
    )
  }
  return (
    <div
      className="flex h-full min-h-0 flex-col"
      style={captureSize ?? undefined}
      data-plugin-editor-surface={fileId}
    >
      {reload.refused ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1.5 text-xs text-destructive">
          <span className="min-w-0 flex-1">
            {t(
              'auto.components.editor.PluginCustomEditorFrame.reloadWaiting',
              "{{value0}} needs to reload, but it hasn't handed over its latest changes.",
              { value0: editor.title }
            )}
          </span>
          <Button type="button" size="xs" variant="outline" onClick={() => void flushFrame()}>
            {t('auto.components.editor.PluginCustomEditorFrame.retryFlush', 'Try again')}
          </Button>
          <Button type="button" size="xs" variant="ghost" onClick={reloadWithoutEdits}>
            {t(
              'auto.components.editor.PluginCustomEditorFrame.reloadAnyway',
              'Reload without them'
            )}
          </Button>
        </div>
      ) : changesLost ? (
        <div className="border-b border-border px-3 py-1.5 text-xs text-destructive">
          {changesNotReturnedText(editor.title)}
        </div>
      ) : saveBlocked ? (
        <div className="border-b border-border px-3 py-1.5 text-xs text-destructive">
          {t(
            'auto.components.editor.PluginCustomEditorFrame.saveBlocked',
            "Couldn't save the latest changes from {{value0}}.",
            { value0: editor.title }
          )}
        </div>
      ) : refusal ? (
        <div className="border-b border-border px-3 py-1.5 text-xs text-destructive">
          {refusal === 'oversized'
            ? t(
                'auto.components.editor.PluginCustomEditorFrame.editTooLarge',
                'This file is too large for {{value0}} to save changes. Use Source instead.',
                { value0: editor.title }
              )
            : t(
                'auto.components.editor.PluginCustomEditorFrame.editsHeld',
                '{{value0}} is sending changes too quickly; Orca applies the latest one shortly.',
                { value0: editor.title }
              )}
        </div>
      ) : isLarge ? (
        <div className="border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
          {t(
            'auto.components.editor.PluginCustomEditorFrame.largeFile',
            'Large file — may take a moment.'
          )}
        </div>
      ) : null}
      <PluginFrameView
        key={frameKey}
        frameRef={frameRef}
        guest={guest}
        name={frameName}
        srcDoc={frameDocument ?? ''}
        onLoad={onFrameLoad}
        title={editor.title}
      />
    </div>
  )
}
