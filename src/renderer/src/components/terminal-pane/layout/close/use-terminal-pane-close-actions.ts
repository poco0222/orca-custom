import { captureTerminalPaneNoticeRetirement } from '../../mounting/terminal-pane-notice-retirement'
import { useTerminalSelectionSearch } from '../../search/use-terminal-selection-search'
import { useCallback, useEffect, useState } from 'react'
import { onActiveTerminalPaneCloseRequest } from './request-active-terminal-pane-close'
import { registerMountedTerminalLeafCloser } from './mounted-terminal-leaf-close-registry'
import { closeTerminalTab } from '../../../terminal/tab-lifecycle/terminal-tab-actions'
import { useAppStore } from '../../../../store/index'
import { retireUnboundRuntimeTerminalPane } from './retire-unbound-runtime-terminal-pane'
import { makePaneKey } from '../../../../../../shared/workspace-layout/stable-pane-id'
import { closeWebRuntimeTerminal } from '@/runtime/hosted-terminals/actions/web-runtime-terminal-close'
import { resolveLeafCloseCopyKind } from '../../../terminal/tab-lifecycle/terminal-close-copy-kind'
import { RUNNING_CLOSE_PROBE_TIMEOUT_MS } from '../../../terminal/tab-lifecycle/terminal-close-ptys'
import { probePtyRunningWork } from '../../../terminal/tab-lifecycle/pty-running-work-probe'
import { clearPaneTerminalError } from '../../errors/terminal-error-accumulation'
import type { TerminalPaneBindingController } from '../ownership/use-terminal-pane-layout-bindings'
import { retireUnboundIpcTerminalPane } from './retire-unbound-ipc-terminal-pane'
import {
  captureTerminalPaneCloseTarget,
  type TerminalPaneCloseTarget
} from './terminal-pane-close-admission'
import { createTerminalPaneCloseRequests } from './terminal-pane-close-requests'
import { commitTerminalSurfaceClose } from '@/store/terminals/retirement/terminal-surface-close-intent'
import { noteAgentLaunchPaneClosedByUser } from '../../../../lib/agent-session/launch/pane/agent-launch-pane-closes'
import { sendUserPaneCloseToLayoutOwner } from './layout-owner-pane-close-command'
import type { TerminalTabCloseIntent } from '../../../terminal/tab-lifecycle/terminal-tab-close-intent'
import type { useTerminalPaneTabDetachActions } from '../detach/use-terminal-pane-tab-detach-actions'

export function useTerminalPaneCloseActions(controller: TerminalPaneBindingController) {
  const {
    clearSessionRestoredBannerForPane,
    managerRef,
    onCloseTab,
    paneTransportsRef,
    pendingCloseConfirmation,
    setPendingCloseConfirmation,
    setTerminalErrorsByPaneId,
    syncPanePtyLayoutBinding,
    syncPanePtyLayoutBindingForLeaf,
    tabId,
    updateSettings,
    worktreeId
  } = controller
  const [closeRequests] = useState(() =>
    createTerminalPaneCloseRequests(setPendingCloseConfirmation)
  )
  useEffect(() => () => closeRequests.dispose(), [closeRequests])
  // The window's half of a split pane's close: its transport, status and pane go.
  const closePaneLocally = useCallback(
    (
      paneId: number,
      committedLeafId: string | undefined,
      reason: TerminalTabCloseIntent,
      closeLastPane: () => void = () => onCloseTab(reason)
    ) => {
      const manager = managerRef.current
      // Why the pane check: main's answer can land after the pane already went.
      if (!manager || (committedLeafId && manager.getLeafId(paneId) !== committedLeafId)) {
        return
      }
      // A sibling went while main answered: this pane is now the tab's last, so its close closes the tab.
      if (manager.getPanes().length <= 1) {
        closeLastPane()
        return
      }
      const ptyId = paneTransportsRef.current.get(paneId)?.getPtyId() ?? null
      closeWebRuntimeTerminal(ptyId, worktreeId)
      clearSessionRestoredBannerForPane(paneId)
      const leafId = manager.getLeafId(paneId)
      if (leafId) {
        const launchPane = useAppStore
          .getState()
          .tabsByWorktree[worktreeId]?.find((tab) => tab.id === tabId)?.agentLaunchPane
        if (reason === 'user' && launchPane?.leafId === leafId && !launchPane.outcome) {
          // The user closed a launch pane whose agent is still starting; main stops that launch.
          noteAgentLaunchPaneClosedByUser(tabId, leafId)
        }
        if (!committedLeafId) {
          commitTerminalSurfaceClose(worktreeId, { kind: 'pane', tabId, leafId })
        }
        retireUnboundIpcTerminalPane({
          getState: useAppStore.getState,
          tabId,
          leafId,
          transport: paneTransportsRef.current.get(paneId),
          getTransports: () => paneTransportsRef.current
        })
        useAppStore.getState().setCacheTimerStartedAt(makePaneKey(tabId, leafId), null)
        useAppStore.getState().dropAgentStatus(makePaneKey(tabId, leafId), { paneRemoved: true })
      }
      setTerminalErrorsByPaneId((current) => clearPaneTerminalError(current, paneId))
      if (leafId) {
        retireUnboundRuntimeTerminalPane({
          getState: useAppStore.getState,
          tabId,
          leafId,
          transport: paneTransportsRef.current.get(paneId),
          getTransports: () => paneTransportsRef.current
        })
        syncPanePtyLayoutBindingForLeaf?.(leafId, null, paneId)
      } else {
        syncPanePtyLayoutBinding(paneId, null)
      }
      manager.closePane(paneId)
    },
    [
      clearSessionRestoredBannerForPane,
      onCloseTab,
      syncPanePtyLayoutBinding,
      syncPanePtyLayoutBindingForLeaf,
      tabId,
      worktreeId,
      managerRef,
      paneTransportsRef,
      setTerminalErrorsByPaneId
    ]
  )
  const captureCloseTarget = useCallback(
    (paneId: number) =>
      captureTerminalPaneCloseTarget(
        { managerRef, paneTransportsRef, tabId },
        paneId,
        useAppStore.getState
      ),
    [managerRef, paneTransportsRef, tabId]
  )
  /** Closes a target just captured or rechecked; main's later answers are checked against it too. */
  const closeTarget = useCallback(
    (
      target: TerminalPaneCloseTarget,
      reason: TerminalTabCloseIntent,
      // The user's answer to a split pane's prompt: it never agreed to close the tab.
      options?: { keepLastPane: boolean }
    ) => {
      const manager = managerRef.current
      if (!manager) {
        return
      }
      const closeLastPane = (): void => {
        if (!options?.keepLastPane) {
          onCloseTab(reason)
        }
      }
      if (manager.getPanes().length <= 1) {
        closeLastPane()
        return
      }
      const { leafId, paneId } = target
      const transport = paneTransportsRef.current.get(paneId)
      const retireNotice = captureTerminalPaneNoticeRetirement({
        tabId,
        worktreeId,
        leafId,
        transport,
        ptyId:
          transport?.getPtyId() ??
          useAppStore.getState().terminalLayoutsByTabId[tabId]?.ptyIdsByLeafId?.[leafId],
        getTransports: () => paneTransportsRef.current
      })
      // Main closes the pane first; the window removes it when main's frame does.
      if (
        sendUserPaneCloseToLayoutOwner(
          { worktreeId, tabId, target },
          {
            onAcceptedClose: retireNotice,
            closeTab: closeLastPane,
            closePaneLocally: (id, committedLeafId) =>
              closePaneLocally(id, committedLeafId, reason, closeLastPane)
          }
        )
      ) {
        return
      }
      closePaneLocally(paneId, undefined, reason, closeLastPane)
    },
    [closePaneLocally, onCloseTab, tabId, worktreeId, managerRef, paneTransportsRef]
  )
  const executeClosePane = useCallback(
    (paneId: number, reason: TerminalTabCloseIntent) => {
      const target = captureCloseTarget(paneId)
      if (target) {
        closeTarget(target, reason)
      }
    },
    [captureCloseTarget, closeTarget]
  )
  const getCloseDialogCopyKind = useCallback(
    (paneId: number) => resolveLeafCloseCopyKind(tabId, managerRef.current?.getLeafId(paneId)),
    [tabId, managerRef]
  )
  const handleRequestClosePane = useCallback(
    (paneId: number) => {
      const target = captureCloseTarget(paneId)
      if (!target) {
        return
      }
      const { ptyId, unbound } = target
      if (!ptyId || (managerRef.current?.getPanes().length ?? 0) <= 1) {
        closeRequests.drop(target.leafId)
        closeTarget(target, 'user')
        return
      }
      const request = closeRequests.start({
        target,
        copyKind: () => getCloseDialogCopyKind(paneId),
        closePane: (prompted) => closeTarget(target, 'user', { keepLastPane: prompted }),
        closeTab: () => onCloseTab('user')
      })
      if (!request) {
        return
      }
      const optedOut = (): boolean =>
        useAppStore.getState().settings?.skipCloseTerminalWithRunningProcessConfirm === true
      const probeTimeout = setTimeout(() => {
        if (unbound && optedOut()) {
          request.close()
        } else {
          request.ask({ asksDespiteOptOut: !unbound })
        }
      }, RUNNING_CLOSE_PROBE_TIMEOUT_MS)
      // Reuse tab-close admission so unanswered-host behavior cannot drift between split and tab closes.
      void probePtyRunningWork([ptyId], { timeoutMs: RUNNING_CLOSE_PROBE_TIMEOUT_MS })
        .then((probes) => {
          clearTimeout(probeTimeout)
          if (probes[0]?.verdict === 'exited' || optedOut()) {
            request.close()
          } else {
            request.ask()
          }
        })
        .catch(() => {
          clearTimeout(probeTimeout)
          if (unbound && !optedOut()) {
            request.ask()
          } else {
            request.close()
          }
        })
    },
    [captureCloseTarget, closeRequests, closeTarget, getCloseDialogCopyKind, managerRef, onCloseTab]
  )

  const closeActivePane = useCallback((): void => {
    const manager = managerRef.current
    const pane = manager?.getActivePane() ?? manager?.getPanes()[0]
    if (pane) {
      handleRequestClosePane(pane.id)
    }
  }, [handleRequestClosePane, managerRef])
  useEffect(
    () => onActiveTerminalPaneCloseRequest(tabId, closeActivePane),
    [closeActivePane, tabId]
  )
  const closeLeafById = useCallback(
    (leafId: string): boolean => {
      const manager = managerRef.current
      const paneId = manager?.getNumericIdForLeaf(leafId) ?? null
      if (paneId === null) {
        return false
      }
      if ((manager?.getPanes().length ?? 0) <= 1) {
        closeTerminalTab(tabId, {
          reason: 'user',
          force: true,
          skipRunningProcessConfirm: true
        })
        return true
      }
      executeClosePane(paneId, 'user')
      return true
    },
    [executeClosePane, managerRef, tabId]
  )
  useEffect(() => registerMountedTerminalLeafCloser(tabId, closeLeafById), [closeLeafById, tabId])
  const { handleSearchSelectedText } = useTerminalSelectionSearch()
  // Bound to the prompt this render shows, so a late second click cannot answer the next one.
  const promptId = pendingCloseConfirmation?.requestId
  const handleConfirmClose = useCallback(
    (dontAskAgain: boolean) => {
      if (promptId === undefined) {
        return
      }
      closeRequests.confirm(
        promptId,
        dontAskAgain
          ? () => void updateSettings({ skipCloseTerminalWithRunningProcessConfirm: true })
          : undefined
      )
    },
    [closeRequests, promptId, updateSettings]
  )
  const handleCancelClose = useCallback(() => {
    if (promptId !== undefined) {
      closeRequests.cancel(promptId)
    }
  }, [closeRequests, promptId])

  return {
    closePaneLocally,
    executeClosePane,
    getCloseDialogCopyKind,
    handleRequestClosePane,
    handleSearchSelectedText,
    handleConfirmClose,
    handleCancelClose
  }
}

export type TerminalPaneCloseController = TerminalPaneBindingController &
  ReturnType<typeof useTerminalPaneCloseActions> &
  ReturnType<typeof useTerminalPaneTabDetachActions>
