import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pureClientDraftTabKey } from '../../shared/workspace-session/pure-client-desktop-overlay'
import { RemoteServerDesktopOverlayStore } from '../runtime/workspace-layout/remote-server-desktop-overlay-store'
import { expect, it } from 'vitest'
import { LOCAL_EXECUTION_HOST_ID as host } from '../../shared/execution-host/execution-host'
import { getDefaultWorkspaceSession } from '../../shared/orca-profiles/constants'
import { editorFileKey } from '../../shared/workspace-layout/editor-tabs/workspace-layout-editor-tab-file'
import { loadWorkspaceLayoutWithoutReport } from '../../shared/workspace-layout/persistence/workspace-layout-load'
import { nameBasedLoadContext } from '../../shared/workspace-layout/persistence/workspace-layout-minted-ids'
import { publishWorkspaceLayout } from '../../shared/workspace-layout/published-layout/workspace-layout-published'
import { applyCommandToSession } from './terminal-topology/pane-admission/terminal-pane-admission'
import { windowViewPatchForMain, windowViewSaveForMain } from './window-save-view'

const workspace = 'repo::/repo'
const file = { filePath: '/repo/a', relativePath: 'a', language: 'plaintext', readOnly: true }
const key = editorFileKey(file)
const draft = { dirtyDraftContent: '', lastKnownDiskSignature: 'before' }

it('keeps a stranded draft off the tab bar until recovery clears its last saved copy', () => {
  const opened = applyCommandToSession(host, getDefaultWorkspaceSession(), {
    type: 'openEditorTab',
    workspace,
    contentType: 'editor',
    tabId: 'log',
    file
  })
  const view = { workspaces: [workspace], editorDrafts: { [workspace]: { [key]: draft } } }
  const stored = windowViewSaveForMain(opened.session!, getDefaultWorkspaceSession(), host, view)
  const closed = applyCommandToSession(host, stored, {
    type: 'closeTabs',
    workspace,
    tabIds: ['log']
  })
  expect(closed.value.ok).toBe(true)
  const saved = windowViewSaveForMain(closed.session!, getDefaultWorkspaceSession(), host, view)
  expect(saved.openFilesByWorktree?.[workspace]).toEqual([
    { ...file, ...draft, worktreeId: workspace }
  ])
  const loaded = loadWorkspaceLayoutWithoutReport(host, saved, nameBasedLoadContext())
  const published = publishWorkspaceLayout(loaded.layout.workspaces[workspace]!, host)
  expect(published.tabs).toEqual([])
  expect(published.editorFiles).toEqual([])
  const clear = { workspaces: [workspace], editorDrafts: {} }
  expect(
    windowViewPatchForMain(saved, {}, host, clear).patch.openFilesByWorktree?.[workspace]
  ).toEqual([])
  expect(
    windowViewSaveForMain(saved, getDefaultWorkspaceSession(), host, clear).openFilesByWorktree?.[
      workspace
    ]
  ).toEqual([])
})

it('persists a read-only change even when the overlay draft text is unchanged', async ({
  onTestFinished
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-draft-overlay-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const env = 'paired'
  const saved = { ...file, ...draft, worktreeId: workspace, runtimeEnvironmentId: env }
  const tab = pureClientDraftTabKey(workspace, file.filePath)
  const store = new RemoteServerDesktopOverlayStore()
  store.initialize(dir)
  await store.ready()
  store.applyPatch(env, 'main', { draftsSet: { [tab]: { ...saved, readOnly: false } } })
  store.applyPatch(env, 'main', { draftsSet: { [tab]: saved } })
  store.dispose()
  const reloaded = new RemoteServerDesktopOverlayStore()
  reloaded.initialize(dir)
  await reloaded.ready()
  const rows = reloaded.getMerged(env)?.openFilesWithDrafts?.[workspace]
  reloaded.dispose()
  expect(rows).toEqual([saved])
})
