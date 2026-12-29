import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mergeDesktopOverlayIntoSession } from '../../../../../main/runtime/workspace-layout/remote-server-desktop-overlay-merge'
import { RemoteServerDesktopOverlayStore } from '../../../../../main/runtime/workspace-layout/remote-server-desktop-overlay-store'
import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { BrowserPageAnnotation } from '../../../../../shared/browser/element-grab/browser-grab-types'
import type { BrowserPage } from '../../../../../shared/browser/workspaces/browser-workspace-types'
import { getDefaultWorkspaceSession } from '../../../../../shared/orca-profiles/constants'
import {
  pureClientDraftTabKey,
  type PureClientDesktopOverlayPatch
} from '../../../../../shared/workspace-session/pure-client-desktop-overlay'
import type { WorkspaceSessionState } from '../../../../../shared/workspace-session/workspace-session-state-types'
import type { AppState } from '@/store/types'
import { buildHydratedEditorSessionState } from '@/store/slices/editor/hydration/hydrated-editor-session-state'
import { withoutRecoveredStrandedDrafts } from '@/lib/workspace/persistence/stranded-editor-drafts'
import { recoveredDraftOverlayPatches } from './pure-client-desktop-overlay-diff'
import { createPureClientDesktopOverlaySync } from './pure-client-desktop-overlay-sync'

const ENV_ID = 'env-overlay-sync'
const HOST_ID = toRuntimeExecutionHostId(ENV_ID)
const REPO_ID = 'repo-remote'
const WORKTREE_ID = `${REPO_ID}::/srv/ws-1`
const BROWSER_TAB_ID = 'browser-tab-1'
const PAGE_ID = 'page-1'

function makeAnnotation(id: string, comment: string): BrowserPageAnnotation {
  const rect = { x: 0, y: 0, width: 100, height: 24 }
  return {
    id,
    browserPageId: PAGE_ID,
    comment,
    intent: 'fix',
    priority: 'important',
    createdAt: '2026-12-11T00:00:00.000Z',
    payload: {
      page: {
        sanitizedUrl: 'https://example.com',
        title: 'Example',
        viewportWidth: 1280,
        viewportHeight: 800,
        scrollX: 0,
        scrollY: 0,
        devicePixelRatio: 1,
        capturedAt: '2026-12-11T00:00:00.000Z'
      },
      target: {
        tagName: 'button',
        selector: 'button.save',
        textSnippet: 'Save',
        htmlSnippet: '<button class="save">Save</button>',
        attributes: {},
        accessibility: {
          role: 'button',
          accessibleName: 'Save',
          ariaLabel: null,
          ariaLabelledBy: null
        },
        rectViewport: rect,
        rectPage: rect,
        computedStyles: {
          display: 'inline-block',
          position: 'static',
          width: '100px',
          height: '24px',
          margin: '0px',
          padding: '0px',
          color: 'rgb(0, 0, 0)',
          backgroundColor: 'rgb(255, 255, 255)',
          border: '0px none',
          borderRadius: '0px',
          fontFamily: 'sans-serif',
          fontSize: '14px',
          fontWeight: '400',
          lineHeight: '20px',
          textAlign: 'left',
          zIndex: 'auto'
        }
      },
      nearbyText: [],
      ancestorPath: [],
      screenshot: null
    }
  }
}

function makeBaseState(): AppState {
  const page: BrowserPage = {
    id: PAGE_ID,
    workspaceId: BROWSER_TAB_ID,
    worktreeId: WORKTREE_ID,
    url: 'https://example.com',
    title: 'Example',
    loading: false,
    faviconUrl: null,
    canGoBack: false,
    canGoForward: false,
    loadError: null,
    createdAt: 1,
    browserRuntimeEnvironmentId: null
  }
  const partial: Partial<AppState> = {
    repos: [
      {
        id: REPO_ID,
        path: '/srv/repo',
        displayName: 'repo',
        badgeColor: '#000',
        addedAt: 0,
        executionHostId: HOST_ID
      }
    ],
    worktreesByRepo: {
      [REPO_ID]: [
        {
          id: WORKTREE_ID,
          repoId: REPO_ID,
          hostId: HOST_ID,
          path: '/srv/ws-1',
          head: 'abc123',
          branch: 'refs/heads/main',
          isBare: false,
          isMainWorktree: false,
          displayName: 'ws-1',
          comment: '',
          linkedIssue: null,
          linkedLinearIssue: null,
          linkedPR: null,
          isArchived: false,
          isUnread: false,
          isPinned: false,
          sortOrder: 0,
          lastActivityAt: 0
        }
      ]
    },
    detectedWorktreesByRepo: {},
    folderWorkspaces: [],
    projectGroups: [],
    openFiles: [],
    editorDrafts: {},
    strandedEditorDrafts: {},
    browserTabsByWorktree: {},
    browserPagesByWorkspace: { [BROWSER_TAB_ID]: [page] },
    remoteBrowserPageHandlesByPageId: {},
    browserAnnotationsByPageId: {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test fixture supplies every AppState field read by createPureClientDesktopOverlaySync
  return partial as AppState
}

function annotationsOf(patch: PureClientDesktopOverlayPatch): unknown {
  const page = patch.browserPagesSet?.[BROWSER_TAB_ID]?.[0]
  return page && 'annotations' in page ? page.annotations : undefined
}

describe('createPureClientDesktopOverlaySync', () => {
  it('syncs and flushes annotation-only and handle-only browser overlay changes', () => {
    const patches: PureClientDesktopOverlayPatch[] = []
    const overlaySync = createPureClientDesktopOverlaySync(ENV_ID, {
      debounceMs: 0,
      sendPatch: (_envId, patch) => {
        patches.push(patch)
      }
    })

    const initial = makeBaseState()
    overlaySync.sync(initial, true)
    expect(patches).toHaveLength(1)
    expect(annotationsOf(patches[0])).toBeUndefined()

    // Only browserAnnotationsByPageId changes: sync() must not return early.
    const note1 = makeAnnotation('ann-1', 'first note')
    const afterSyncEdit: AppState = {
      ...initial,
      browserAnnotationsByPageId: { [PAGE_ID]: [note1] }
    }
    overlaySync.sync(afterSyncEdit)
    expect(patches).toHaveLength(2)
    expect(annotationsOf(patches[1])).toEqual([note1])

    // Only browserAnnotationsByPageId changes before flush(): flush() must send it.
    const note2 = makeAnnotation('ann-1', 'updated note')
    const afterFlushEdit: AppState = {
      ...afterSyncEdit,
      browserAnnotationsByPageId: { [PAGE_ID]: [note2] }
    }
    overlaySync.flush(afterFlushEdit)
    expect(patches).toHaveLength(3)
    expect(annotationsOf(patches[2])).toEqual([note2])

    // Only remoteBrowserPageHandlesByPageId changes: sync() must remove the now host-backed tab.
    const afterHandleChange: AppState = {
      ...afterFlushEdit,
      remoteBrowserPageHandlesByPageId: {
        [PAGE_ID]: { environmentId: ENV_ID, remotePageId: 'remote-1' }
      }
    }
    overlaySync.sync(afterHandleChange)
    expect(patches).toHaveLength(4)
    expect(patches[3].browserPagesRemove).toEqual([BROWSER_TAB_ID])
  })

  it.each([
    ['text', 'unsaved', true],
    ['an emptied file', '', true],
    ['text, server stream closed', 'unsaved', false]
  ])(
    'keeps a draft under a read-only server tab across relaunches until recovered (%s)',
    async (_name, text, isStreamOpen) => {
      const dir = mkdtempSync(join(tmpdir(), 'orca-overlay-draft-'))
      const filePath = '/srv/ws-1/a.md'
      const file = { filePath, relativePath: 'a.md', worktreeId: WORKTREE_ID, language: 'markdown' }
      // The server publishes the tab read-only and never sees the draft.
      const lastSeen: WorkspaceSessionState = {
        ...getDefaultWorkspaceSession(),
        openFilesByWorktree: {
          [WORKTREE_ID]: [{ ...file, runtimeEnvironmentId: ENV_ID, readOnly: true }]
        }
      }
      const launch = async () => {
        const store = new RemoteServerDesktopOverlayStore(0)
        store.initialize(dir)
        await store.ready()
        const overlay = store.getMerged(ENV_ID)
        const session = overlay
          ? mergeDesktopOverlayIntoSession(ENV_ID, lastSeen, overlay)
          : lastSeen
        const hydrated = buildHydratedEditorSessionState(session, new Set([WORKTREE_ID]), null)
        const state: AppState = { ...makeBaseState(), ...hydrated.state }
        expect(state.openFiles).toMatchObject([{ filePath, readOnly: true, isDirty: false }])
        const overlaySync = createPureClientDesktopOverlaySync(ENV_ID, {
          debounceMs: 0,
          sendPatch: (envId, patch) => void store.applyPatch(envId, 'main', patch)
        })
        const waiting = Object.values(state.strandedEditorDrafts).flat()
        return { store, state, waiting, overlaySync }
      }
      try {
        const seeded = new RemoteServerDesktopOverlayStore(0)
        seeded.initialize(dir)
        await seeded.ready()
        seeded.applyPatch(ENV_ID, 'main', {
          draftsSet: {
            [pureClientDraftTabKey(WORKTREE_ID, filePath)]: { ...file, dirtyDraftContent: text }
          }
        })
        seeded.dispose()

        for (let relaunch = 0; relaunch < 2; relaunch++) {
          const { store, state, waiting, overlaySync } = await launch()
          expect(waiting.map((draft) => draft.dirtyDraftContent)).toEqual([text])
          overlaySync.sync(state, true)
          store.dispose()
        }

        const { store, state, waiting, overlaySync } = await launch()
        if (isStreamOpen) {
          overlaySync.sync(state, true)
        }
        const settled: AppState = {
          ...state,
          strandedEditorDrafts: withoutRecoveredStrandedDrafts(
            state.strandedEditorDrafts,
            new Set(waiting)
          )
        }
        if (isStreamOpen) {
          overlaySync.sync(settled)
        } else {
          const recovered = waiting.map((draft) => ({ worktreeId: WORKTREE_ID, file: draft }))
          for (const [envId, patch] of recoveredDraftOverlayPatches(settled, recovered)) {
            store.applyPatch(envId, 'main', patch)
          }
        }
        store.dispose()

        const after = await launch()
        expect(after.waiting).toEqual([])
        after.store.dispose()
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  )

  it('does not reopen a server file closed while its draft still waits', () => {
    const waiting = {
      filePath: '/srv/ws-1/a.md',
      relativePath: 'a.md',
      worktreeId: WORKTREE_ID,
      language: 'markdown',
      runtimeEnvironmentId: ENV_ID,
      dirtyDraftContent: 'unsaved'
    }
    const patches: PureClientDesktopOverlayPatch[] = []
    createPureClientDesktopOverlaySync(ENV_ID, {
      debounceMs: 0,
      sendPatch: (_envId, patch) => void patches.push(patch)
    }).sync({ ...makeBaseState(), strandedEditorDrafts: { [WORKTREE_ID]: [waiting] } }, true)

    // The server no longer lists the file, so only this desktop's saved draft names it.
    const session = mergeDesktopOverlayIntoSession(
      ENV_ID,
      { ...getDefaultWorkspaceSession(), unifiedTabs: {} },
      { openFilesWithDrafts: { [WORKTREE_ID]: Object.values(patches[0]?.draftsSet ?? {}) } }
    )
    const { state } = buildHydratedEditorSessionState(session, new Set([WORKTREE_ID]), null)
    expect(state.openFiles).toEqual([])
    expect(state.strandedEditorDrafts[WORKTREE_ID]).toMatchObject([
      { dirtyDraftContent: 'unsaved' }
    ])
  })
})
