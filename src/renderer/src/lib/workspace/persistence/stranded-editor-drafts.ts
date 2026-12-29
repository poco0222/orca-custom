import { createEditorTabFileResolver } from '../../../../../shared/workspace-layout/editor-tabs/workspace-layout-editor-tab-file'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { PersistedOpenFile } from '../../../../../shared/workspace-session/workspace-session-state-types'

/** Saved drafts no restored tab took (folder gone while Orca was closed, or the path reopened read-only), by owner key; saves carry them until recovered. An emptied list stays, so later saves still clear main's copy. */
export type StrandedEditorDrafts = Record<string, PersistedOpenFile[]>

/** Every row holding unsaved text, for a workspace that restores no tabs. */
export function strandedDraftFiles(files: readonly PersistedOpenFile[]): PersistedOpenFile[] {
  return files.filter((file) => file.dirtyDraftContent !== undefined)
}

function fileOwnerKey(file: PersistedOpenFile): string {
  return `${file.runtimeEnvironmentId ?? ''}\n${file.filePath}`
}

function sameDraftText(a: PersistedOpenFile, b: PersistedOpenFile): boolean {
  return fileOwnerKey(a) === fileOwnerKey(b) && a.dirtyDraftContent === b.dirtyDraftContent
}

/** Rows of a restored workspace whose text its tabs do not show: a file's first row makes its tab, and a read-only tab restores clean. */
export function unrestoredDraftFiles(files: readonly PersistedOpenFile[]): PersistedOpenFile[] {
  const shown = new Map<string, string | undefined>()
  for (const file of files) {
    const key = fileOwnerKey(file)
    if (!shown.has(key)) {
      shown.set(key, file.readOnly === true ? undefined : file.dirtyDraftContent)
    }
  }
  return strandedDraftFiles(files).filter(
    (file) => shown.get(fileOwnerKey(file)) !== file.dirtyDraftContent
  )
}

/** Splits off files main keeps only for their unsaved text: read-only, with no editor tab left. */
export function splitClosedDraftFiles(
  worktreeId: string,
  files: PersistedOpenFile[],
  tabs: readonly Pick<Tab, 'contentType' | 'entityId'>[]
): { open: PersistedOpenFile[]; closed: PersistedOpenFile[] } {
  const waiting = files.filter(
    (file) => file.readOnly === true && file.dirtyDraftContent !== undefined
  )
  if (waiting.length === 0) {
    return { open: files, closed: [] }
  }
  const editorTabs = tabs.filter((tab) => tab.contentType === 'editor')
  const fileOf = createEditorTabFileResolver({ worktreeId, tabs: editorTabs, editorFiles: files })
  const shown = new Set(
    editorTabs.flatMap((tab) => {
      const file = fileOf(tab.entityId)
      return file ? [fileOwnerKey(file)] : []
    })
  )
  const closedKeys = new Set(waiting.map(fileOwnerKey).filter((key) => !shown.has(key)))
  return {
    open: files.filter((file) => !closedKeys.has(fileOwnerKey(file))),
    closed: files.filter((file) => closedKeys.has(fileOwnerKey(file)))
  }
}

/** Whether any draft still waits for recovery. */
export function hasStrandedDrafts(stranded: StrandedEditorDrafts): boolean {
  return Object.values(stranded).some((drafts) => drafts.length > 0)
}

/** Adds drafts not already waiting; known entries keep their identity, which settles a recovery in flight. */
export function withAddedStrandedDrafts(
  stranded: StrandedEditorDrafts,
  ownerKey: string,
  drafts: readonly PersistedOpenFile[]
): StrandedEditorDrafts {
  const waiting = [...(stranded[ownerKey] ?? [])]
  const before = waiting.length
  for (const draft of drafts) {
    if (!waiting.some((held) => sameDraftText(held, draft))) {
      waiting.push(draft)
    }
  }
  return waiting.length === before ? stranded : { ...stranded, [ownerKey]: waiting }
}

/** A live tab's own draft wins; a clean or read-only live tab's row carries the stranded text. */
export function withStrandedEditorDrafts(
  byWorktree: Record<string, PersistedOpenFile[]>,
  stranded: StrandedEditorDrafts
): Record<string, PersistedOpenFile[]> {
  for (const [ownerKey, drafts] of Object.entries(stranded)) {
    const live = byWorktree[ownerKey]
    if (!live) {
      byWorktree[ownerKey] = drafts
      continue
    }
    if (drafts.length === 0) {
      continue
    }
    const unheld = new Map(drafts.map((draft) => [fileOwnerKey(draft), draft]))
    const merged = live.map((file) => {
      const key = fileOwnerKey(file)
      const draft = unheld.get(key)
      unheld.delete(key)
      return file.dirtyDraftContent === undefined && draft ? withDraftOf(file, draft) : file
    })
    byWorktree[ownerKey] = [...merged, ...unheld.values()]
  }
  return byWorktree
}

function withDraftOf(file: PersistedOpenFile, draft: PersistedOpenFile): PersistedOpenFile {
  return {
    ...file,
    dirtyDraftContent: draft.dirtyDraftContent,
    ...(draft.lastKnownDiskSignature
      ? { lastKnownDiskSignature: draft.lastKnownDiskSignature }
      : {})
  }
}

/** Drops drafts whose text a recovered tab now holds. */
export function withoutRecoveredStrandedDrafts(
  stranded: StrandedEditorDrafts,
  recovered: ReadonlySet<PersistedOpenFile>
): StrandedEditorDrafts {
  if (recovered.size === 0) {
    return stranded
  }
  const next: StrandedEditorDrafts = {}
  for (const [ownerKey, drafts] of Object.entries(stranded)) {
    const kept = drafts.filter((file) => !recovered.has(file))
    next[ownerKey] = kept.length === drafts.length ? drafts : kept
  }
  return next
}
