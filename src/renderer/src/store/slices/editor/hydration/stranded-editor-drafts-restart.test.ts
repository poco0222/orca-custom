// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import type { AppState } from '@/store/types'
import { recoverStrandedEditorDrafts } from '@/components/editor/model-lifetime/retention/stranded-editor-draft-recovery'
import { createUntitledMarkdownFile } from '@/lib/editor/file-operations/create-untitled-markdown'
import type { LayoutApplyHandlers } from '@/runtime/workspace-layout/commands/layout-apply-send'
import { applyMovedInSessionRehydration } from '@/runtime/window-ownership/window-ownership-move-in-apply'
import {
  windowViewPatchForMain,
  windowViewSaveForMain
} from '../../../../../../main/persistence/window-save-view'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import { getDefaultWorkspaceSession } from '../../../../../../shared/orca-profiles/constants'
import { applyLayoutCommand } from '../../../../../../shared/workspace-layout/workspace-layout-commands'
import { loadWorkspaceLayoutWithoutReport } from '../../../../../../shared/workspace-layout/persistence/workspace-layout-load'
import { nameBasedLoadContext } from '../../../../../../shared/workspace-layout/persistence/workspace-layout-minted-ids'
import { saveWorkspaceLayout } from '../../../../../../shared/workspace-layout/persistence/workspace-layout-save'
import { ownedEditorFileId } from '../../../../../../shared/workspace-session/workspace-session-pane-ownership'
import { parseWorkspaceSession } from '../../../../../../shared/workspace-session/workspace-session-schema'
import type {
  PersistedOpenFile,
  WorkspaceSessionState
} from '../../../../../../shared/workspace-session/workspace-session-state-types'
import {
  forgetWindowLayoutCopies,
  patchWithMainOwnedView,
  withMainOwnedView
} from '../../../../lib/workspace/persistence/main-owned-session-saves'
import { buildWorkspaceSessionPayload } from '../../../../lib/workspace/persistence/workspace-session'
import { buildWorkspaceSessionPatch } from '../../../../lib/workspace/persistence/workspace-session-patch'

vi.mock('@/lib/editor/file-operations/create-untitled-markdown', () => ({
  createUntitledMarkdownFile: vi.fn()
}))

const main = vi.hoisted(() => ({ refusesTabs: false }))
vi.mock('@/runtime/workspace-layout/commands/layout-apply-send', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sendLayoutApply: (
    _state: unknown,
    _worktreeId: string,
    command: { tabId: string },
    handlers: LayoutApplyHandlers
  ) => {
    setTimeout(() =>
      main.refusesTabs
        ? handlers.refused?.('call_failed')
        : handlers.apply({ tabId: command.tabId }, { framesKey: 'local', routed: false })
    )
    return true
  }
}))

const GONE = 'repo::/gone'
const PATH = '/gone/a.md'
const HOST = LOCAL_EXECUTION_HOST_ID

function row(fields: Partial<PersistedOpenFile> = {}): PersistedOpenFile {
  return {
    filePath: PATH,
    relativePath: 'a.md',
    worktreeId: GONE,
    language: 'markdown',
    ...fields
  }
}

function sessionWith(files: PersistedOpenFile[]): WorkspaceSessionState {
  return {
    ...getDefaultWorkspaceSession(),
    openFilesByWorktree: { [GONE]: files },
    unifiedTabs: {
      [GONE]: [
        {
          id: 'tab-a',
          entityId: PATH,
          worktreeId: GONE,
          groupId: 'group-a',
          contentType: 'editor',
          label: 'a.md',
          customLabel: null,
          color: null,
          sortOrder: 0,
          createdAt: 1
        }
      ]
    },
    tabGroups: {
      [GONE]: [{ id: 'group-a', worktreeId: GONE, activeTabId: 'tab-a', tabOrder: ['tab-a'] }]
    }
  }
}

/** Boots a window on `stored`; the workspace folder is listed only when `present`. */
function restart(stored: WorkspaceSessionState, present: boolean): void {
  forgetWindowLayoutCopies()
  useAppStore.setState(useAppStore.getInitialState(), true)
  setCatalog(present)
  useAppStore.getState().hydrateEditorSession(stored)
}

function setCatalog(present: boolean): void {
  const paths = present ? ['/repo', '/gone'] : ['/repo']
  useAppStore.setState(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a partial catalog with only the fields hydration validity reads.
    {
      repos: [{ id: 'repo', path: '/repo', kind: 'git', executionHostId: 'local' }],
      worktreesByRepo: {
        repo: paths.map((path) => ({
          id: `repo::${path}`,
          repoId: 'repo',
          path,
          hostId: 'local',
          branch: ''
        }))
      },
      detectedWorktreesByRepo: {},
      folderWorkspaces: []
    } as unknown as Partial<AppState>
  )
}

function fromDisk(session: WorkspaceSessionState): WorkspaceSessionState {
  const parsed = parseWorkspaceSession(JSON.parse(JSON.stringify(session)))
  if (!parsed.ok) {
    throw new Error(parsed.error)
  }
  return parsed.value
}

/** The whole save (quit) through main's merge and the disk schema. */
function saveAll(stored: WorkspaceSessionState): WorkspaceSessionState {
  const { state, view } = withMainOwnedView({
    state: buildWorkspaceSessionPayload(useAppStore.getState()),
    hostId: HOST
  })
  return fromDisk(windowViewSaveForMain(stored, state, HOST, view))
}

/** The debounced save of the editor fields alone. */
function savePatch(stored: WorkspaceSessionState): WorkspaceSessionState {
  const { patch, view } = patchWithMainOwnedView(
    HOST,
    buildWorkspaceSessionPatch(useAppStore.getState(), ['openFiles', 'strandedEditorDrafts'])
  )
  return fromDisk({ ...stored, ...windowViewPatchForMain(stored, patch, HOST, view).patch })
}

/** The path opens read-only: main applies the real command, the window draws the tab. */
function openReadOnly(stored: WorkspaceSessionState): WorkspaceSessionState {
  const loaded = loadWorkspaceLayoutWithoutReport(HOST, stored, nameBasedLoadContext())
  const opened = applyLayoutCommand(
    loaded.layout,
    {
      type: 'openEditorTab',
      workspace: GONE,
      fileId: PATH,
      contentType: 'editor',
      file: { filePath: PATH, relativePath: 'a.md', language: 'markdown', readOnly: true }
    },
    { mintId: () => 'mint', mintLeafId: () => 'mint-leaf', now: () => 1 }
  )
  if (!opened.ok) {
    throw new Error('open refused')
  }
  useAppStore.setState({
    openFiles: [
      {
        id: PATH,
        filePath: PATH,
        relativePath: 'a.md',
        worktreeId: GONE,
        language: 'markdown',
        isDirty: false,
        readOnly: true,
        mode: 'edit'
      }
    ]
  })
  return fromDisk({ ...stored, ...saveWorkspaceLayout({ ...loaded, layout: opened.model }) })
}

const strandedTexts = (): (string | undefined)[] =>
  Object.values(useAppStore.getState().strandedEditorDrafts)
    .flat()
    .map((file) => file.dirtyDraftContent)

const tabsOfPath = () =>
  useAppStore
    .getState()
    .openFiles.filter((file) => file.filePath === PATH)
    .map((file) => ({ readOnly: file.readOnly === true, isDirty: file.isDirty }))

const readOnlyRowWithDraft = (text: string) =>
  sessionWith([row({ readOnly: true, dirtyDraftContent: text })])

describe('an unsaved draft whose workspace folder disappeared while Orca was closed', () => {
  beforeEach(() => forgetWindowLayoutCopies())

  it('is still in the session the window saves after restoring', () => {
    const stored = sessionWith([row({ dirtyDraftContent: 'unsaved' })])
    restart(stored, false)

    expect(saveAll(stored).openFilesByWorktree?.[GONE]).toEqual([
      expect.objectContaining({ filePath: PATH, dirtyDraftContent: 'unsaved' })
    ])
  })

  it.each([
    ['text', 'unsaved', saveAll],
    ['an emptied file', '', saveAll],
    ['text, saved as a patch', 'unsaved', savePatch],
    ['an emptied file, saved as a patch', '', savePatch]
  ])(
    'survives a read-only reopen of its path and later restarts until recovered (%s)',
    (_name, text, save) => {
      let stored = sessionWith([
        row({ dirtyDraftContent: text, lastKnownDiskSignature: 'sig-before' })
      ])
      restart(stored, false)

      // The folder returns before recovery ran, and the same path opens read-only.
      setCatalog(true)
      stored = save(openReadOnly(stored))

      // Restored, gone again, restored: the text never leaves the disk and the tab never turns writable.
      for (const present of [true, false, true]) {
        restart(stored, present)
        expect(strandedTexts()).toEqual([text])
        expect(tabsOfPath()).toEqual(present ? [{ readOnly: true, isDirty: false }] : [])
        expect(useAppStore.getState().editorDrafts).toEqual({})
        stored = save(stored)
        expect(stored.openFilesByWorktree?.[GONE]).toEqual([
          expect.objectContaining({
            readOnly: true,
            dirtyDraftContent: text,
            lastKnownDiskSignature: 'sig-before'
          })
        ])
      }

      const recovered = new Set(Object.values(useAppStore.getState().strandedEditorDrafts).flat())
      useAppStore.getState().settleRecoveredStrandedEditorDrafts(recovered)
      stored = save(stored)
      expect(stored.openFilesByWorktree?.[GONE]?.[0]).not.toHaveProperty('dirtyDraftContent')
      restart(stored, true)
      expect(strandedTexts()).toEqual([])
      expect(tabsOfPath()).toEqual([{ readOnly: true, isDirty: false }])
    }
  )

  it('never replaces newer text typed into the reopened file', () => {
    const stored = sessionWith([row({ dirtyDraftContent: 'old' })])
    restart(stored, false)
    setCatalog(true)
    useAppStore.setState({
      openFiles: [
        {
          id: PATH,
          filePath: PATH,
          relativePath: 'a.md',
          worktreeId: GONE,
          language: 'markdown',
          isDirty: true,
          mode: 'edit'
        }
      ],
      editorDrafts: { [PATH]: 'newer' }
    })

    expect(saveAll(stored).openFilesByWorktree?.[GONE]).toEqual([
      expect.objectContaining({ dirtyDraftContent: 'newer' })
    ])
    expect(strandedTexts()).toEqual(['old'])
  })

  it('is kept when a repeated row for the same file restores the tab without it', () => {
    restart(sessionWith([row({ readOnly: true }), row({ dirtyDraftContent: 'unsaved' })]), true)
    expect(tabsOfPath()).toEqual([{ readOnly: true, isDirty: false }])
    expect(strandedTexts()).toEqual(['unsaved'])
  })

  it('leaves the read-only row only once a tab main accepted holds its text', async () => {
    const createUntitled = vi.mocked(createUntitledMarkdownFile)
    const untitled = {
      filePath: '/repo/untitled.md',
      relativePath: 'untitled.md',
      worktreeId: 'repo::/repo',
      language: 'markdown',
      isUntitled: true as const,
      mode: 'edit' as const
    }
    const stored = readOnlyRowWithDraft('unsaved')
    restart(stored, true)
    // Every attempt ends by settling what it recovered, even nothing.
    const settled = vi.fn(useAppStore.getState().settleRecoveredStrandedEditorDrafts)
    const attempt = async (): Promise<void> => {
      settled.mockClear()
      useAppStore.setState({
        settleRecoveredStrandedEditorDrafts: settled,
        activeWorktreeId: 'repo::/repo',
        activeWorkspaceExecutionHostId: 'local'
      })
      recoverStrandedEditorDrafts()
      await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce())
    }
    const savedDraftOf = (session: WorkspaceSessionState, key: string) =>
      session.openFilesByWorktree?.[key]?.[0]?.dirtyDraftContent

    createUntitled.mockRejectedValue(new Error('disk full'))
    await attempt()
    expect(savedDraftOf(saveAll(stored), GONE)).toBe('unsaved')

    createUntitled.mockResolvedValue(untitled)
    main.refusesTabs = true
    await attempt()
    expect(savedDraftOf(saveAll(stored), GONE)).toBe('unsaved')

    main.refusesTabs = false
    await attempt()
    expect(strandedTexts()).toEqual([])
    const saved = buildWorkspaceSessionPayload(useAppStore.getState())
    expect(savedDraftOf(saved, 'repo::/repo')).toBe('unsaved')
    expect(savedDraftOf(saved, GONE)).toBeUndefined()
    expect(tabsOfPath()).toEqual([{ readOnly: true, isDirty: false }])
  })

  it.each([
    ['shows', GONE],
    ['does not show', null]
  ])('comes along when its workspace moves into a window that %s it', (_name, activeWorktreeId) => {
    const stored = readOnlyRowWithDraft('unsaved')
    restart(sessionWith([row({ readOnly: true })]), true)
    useAppStore.setState({ activeWorktreeId })

    // Twice: a repeated move-in must not queue the same text again.
    for (let move = 0; move < 2; move++) {
      applyMovedInSessionRehydration({
        store: useAppStore,
        isRuntimePartition: false,
        snapshot: { claims: [], ownerByWorkspace: {} },
        entries: [{ identity: `local|${GONE}`, workspaceKey: GONE }],
        stillOwned: [GONE],
        session: stored
      })
    }

    expect(strandedTexts()).toEqual(['unsaved'])
    expect(tabsOfPath()).toEqual([{ readOnly: true, isDirty: false }])
    expect(saveAll(stored).openFilesByWorktree?.[GONE]?.[0]?.dirtyDraftContent).toBe('unsaved')
  })
})

describe('a read-only file closed while its unsaved text still waits', () => {
  beforeEach(() => forgetWindowLayoutCopies())

  const remote = { runtimeEnvironmentId: 'env-1' }
  const ownedId = (runtimeEnvironmentId?: string) =>
    ownedEditorFileId(PATH, GONE, runtimeEnvironmentId)
  const waiting = (fields: Partial<PersistedOpenFile> = {}) =>
    row({ readOnly: true, dirtyDraftContent: 'unsaved', ...fields })
  const settleAll = () => {
    const drafts = Object.values(useAppStore.getState().strandedEditorDrafts).flat()
    useAppStore.getState().settleRecoveredStrandedEditorDrafts(new Set(drafts))
  }

  /** What main stores once the tabs named by `entityIds` are the only ones left. */
  function sessionShowing(
    files: PersistedOpenFile[],
    entityIds: readonly string[]
  ): WorkspaceSessionState {
    const stored = sessionWith(files)
    const [tab] = stored.unifiedTabs![GONE]!
    if (entityIds.length === 0) {
      return { ...stored, unifiedTabs: {}, tabGroups: {} }
    }
    const tabs = entityIds.map((entityId, index) => ({ ...tab!, id: `tab-${index}`, entityId }))
    const tabOrder = tabs.map(({ id }) => id)
    return {
      ...stored,
      unifiedTabs: { [GONE]: tabs },
      tabGroups: {
        [GONE]: [{ id: 'group-a', worktreeId: GONE, activeTabId: tabOrder[0]!, tabOrder }]
      }
    }
  }

  it.each([
    ['text, whole save', 'unsaved', saveAll],
    ['text, patch', 'unsaved', savePatch],
    ['an emptied file, whole save', '', saveAll],
    ['an emptied file, patch', '', savePatch]
  ])('waits for recovery without its page, then is gone for good (%s)', (_name, text, save) => {
    let stored: WorkspaceSessionState = {
      ...sessionShowing([waiting({ dirtyDraftContent: text })], []),
      activeFileIdByWorktree: { [GONE]: PATH },
      activeTabTypeByWorktree: { [GONE]: 'editor' }
    }
    for (let launch = 0; launch < 2; launch++) {
      restart(stored, true)
      expect(tabsOfPath()).toEqual([])
      expect(strandedTexts()).toEqual([text])
      expect(useAppStore.getState().activeFileIdByWorktree).toEqual({})
      expect(useAppStore.getState().activeTabTypeByWorktree).toEqual({})
      stored = save(stored)
      expect(stored.openFilesByWorktree?.[GONE]).toEqual([
        expect.objectContaining({ readOnly: true, dirtyDraftContent: text })
      ])
    }

    settleAll()
    stored = save(stored)
    expect(stored.openFilesByWorktree?.[GONE] ?? []).toEqual([])
    restart(stored, true)
    expect(strandedTexts()).toEqual([])
    expect(tabsOfPath()).toEqual([])
  })

  it.each([
    ['its bare path', PATH],
    ['its owned id', ownedId()]
  ])('stays open read-only while a tab still names it by %s', (_name, entityId) => {
    restart(sessionShowing([waiting()], [entityId]), true)
    expect(tabsOfPath()).toEqual([{ readOnly: true, isDirty: false }])
    expect(strandedTexts()).toEqual(['unsaved'])
  })

  it.each([
    ['the local file by its path', [PATH], undefined],
    ['the local file by its owned id', [ownedId()], undefined],
    ['the server file', [ownedId('env-1')], 'env-1']
  ])('closes only the same path of the other host: a tab shows %s', (_name, entityIds, shown) => {
    const files = [
      waiting({ dirtyDraftContent: 'local' }),
      waiting({ ...remote, dirtyDraftContent: 'server' })
    ]
    restart(sessionShowing(files, entityIds), true)
    expect(useAppStore.getState().openFiles.map((file) => file.runtimeEnvironmentId)).toEqual([
      shown
    ])
    expect(strandedTexts().sort()).toEqual(['local', 'server'])
  })

  it('still opens from a session saved before tabs had their own list', () => {
    const { unifiedTabs: _tabs, tabGroups: _groups, ...legacy } = sessionWith([waiting()])
    restart(legacy, true)
    expect(tabsOfPath()).toEqual([{ readOnly: true, isDirty: false }])
    expect(strandedTexts()).toEqual(['unsaved'])
  })

  it('keeps every text of a repeated row once the file has no tab', () => {
    restart(sessionShowing([row({ dirtyDraftContent: 'typed' }), waiting()], []), true)
    expect(tabsOfPath()).toEqual([])
    expect(strandedTexts()).toEqual(['typed', 'unsaved'])
  })
})
