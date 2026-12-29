import { focusTerminalTabSurface } from '@/components/terminal-pane/input/focus/focus-terminal-tab-surface'
import { activateStructuredAgentSessionTab } from '@/lib/agent-session/structured-agent-session-tab-activation'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import type { WorktreeEventRuntime } from '@/hooks/ipc-events/workspace-catalog/worktree-event-runtime'
import { useAppStore } from '@/store/index'
import type { PreloadApi } from '../../../../preload/api-types'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'

type RoutedActivationHandler = Parameters<PreloadApi['ui']['onActivateWorktree']>[0]

const DEFERRED_REVEAL_TIMEOUT_MS = 5_000
let cancelPendingReveal: (() => void) | null = null

let requestCount = 0
let latestTabRequest = 0
let latestShown = { request: 0, worktreeId: '' }

function trySelectRevealedTab(
  worktreeId: string,
  tabId: string,
  beforeSelect?: () => void
): boolean {
  const state = useAppStore.getState()
  const tab = (state.unifiedTabsByWorktree[worktreeId] ?? []).find(
    (candidate) => candidate.id === tabId
  )
  if (!tab) {
    return false
  }
  beforeSelect?.()
  if (tab.contentType === 'agent-session') {
    return activateStructuredAgentSessionTab({ worktreeId, tabId })
  }
  state.focusGroup(worktreeId, tab.groupId)
  state.activateTab(tab.id, { worktreeId })
  if (tab.contentType === 'terminal') {
    const activeLeafId = state.terminalLayoutsByTabId[tab.entityId]?.activeLeafId ?? null
    focusTerminalTabSurface(tab.entityId, activeLeafId)
  }
  return true
}

/** Select and focus a specific tab after cross-window routing (Cmd+J, S10), waiting briefly if frames hydrate later. */
export function selectRevealedTabInWorktree(
  worktreeId: string,
  tabId: string,
  onLateReveal?: () => void
): boolean {
  cancelPendingReveal?.()
  if (trySelectRevealedTab(worktreeId, tabId)) {
    return true
  }
  const unsubscribe = useAppStore.subscribe((state) => {
    if (state.activeWorktreeId !== worktreeId) {
      cleanup()
      return
    }
    // Selecting writes the store synchronously, so this must stop listening first.
    trySelectRevealedTab(worktreeId, tabId, () => {
      cleanup()
      onLateReveal?.()
    })
  })
  const timer = setTimeout(() => cleanup(), DEFERRED_REVEAL_TIMEOUT_MS)
  const cleanup = (): void => {
    clearTimeout(timer)
    unsubscribe()
    if (cancelPendingReveal === cleanup) {
      cancelPendingReveal = null
    }
  }
  cancelPendingReveal = cleanup
  return false
}

/** Handles main's `ui:activateWorktree`: show the workspace, then the routed tab if it names one. */
export function createRoutedActivationHandler(
  activateNotifiedWorktree: WorktreeEventRuntime['activateNotifiedWorktree']
): RoutedActivationHandler {
  return ({
    repoId,
    worktreeId,
    executionHostId,
    tabId,
    setup,
    startup,
    defaultTabs,
    providesInitialSurface
  }) => {
    const request = ++requestCount
    if (tabId) {
      latestTabRequest = request
      cancelPendingReveal?.()
    }
    const { workspaceSessionReady, activeWorktreeId } = useAppStore.getState()
    // Before the session is ready, a selection change is the restore, not the user leaving.
    const startedOn = workspaceSessionReady ? activeWorktreeId : null
    let revealed = false
    const isCurrent = (): boolean => {
      if (revealed || latestTabRequest > request) {
        return false
      }
      if (!tabId) {
        return true
      }
      const shown = useAppStore.getState().activeWorktreeId
      const userLeft =
        startedOn !== null && shown !== null && shown !== startedOn && shown !== worktreeId
      const newerShown = latestShown.request > request && latestShown.worktreeId !== worktreeId
      return !userLeft && !newerShown
    }
    const revealTab = (): boolean =>
      tabId
        ? selectRevealedTabInWorktree(worktreeId, tabId, () => {
            revealed = true
          })
        : false
    const afterActivation = (): void => {
      if (request > latestShown.request && useAppStore.getState().activeWorktreeId === worktreeId) {
        latestShown = { request, worktreeId }
      }
      if (isCurrent()) {
        revealTab()
      }
    }

    if (tabId && activeWorktreeId === worktreeId) {
      useAppStore.getState().setActiveView('terminal')
      if (revealTab()) {
        return
      }
    }
    if (parseWorkspaceKey(worktreeId)?.type === 'folder' || !repoId) {
      activateAndRevealWorkspace(worktreeId, {
        ...(executionHostId ? { executionHostId } : {}),
        ...(providesInitialSurface ? { providesInitialSurface } : {}),
        fromOwnerRouting: true
      })
      afterActivation()
      return
    }
    const allowRuntimeEnvironment = Boolean(executionHostId?.startsWith('runtime:'))
    // A superseded create must still run its commands.
    const hasLaunchWork = Boolean(setup || startup || defaultTabs)
    void activateNotifiedWorktree(
      {
        type: 'activateWorktree',
        repoId,
        worktreeId,
        ...(setup ? { setup } : {}),
        ...(startup ? { startup } : {}),
        ...(defaultTabs ? { defaultTabs } : {}),
        ...(providesInitialSurface ? { providesInitialSurface } : {})
      },
      {
        allowRuntimeEnvironment,
        ...(executionHostId ? { executionHostId } : {}),
        ...(hasLaunchWork ? {} : { isCurrent }),
        fromOwnerRouting: true
      }
    )
      .then(afterActivation)
      .catch((error) => console.error('Failed to activate CLI-created worktree:', error))
  }
}
