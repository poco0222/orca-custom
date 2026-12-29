import type { AppState } from '@/store/types'
import {
  buildTerminalTabRetirementPlan,
  getTerminalPtyOwnershipIdentity
} from '@/store/terminals/retirement/terminal-tab-retirement'
import { locateTerminalTab } from '@/store/terminals/ownership/terminal-tab-location'
import {
  resolveTerminalHostOwnership,
  type TerminalHostOwnership
} from '@/lib/workspace/ownership/terminal-worktree-route'
import { parseRemoteRuntimePtyId } from '../../../../../../shared/remote-runtime/remote-runtime-pty-id'
import { getRuntimeEnvironmentRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { panesLeftAfterPendingCloses } from '@/runtime/workspace-layout/intents/layout-owner-pane-intents'
import type { TerminalPaneBindingController } from '../ownership/use-terminal-pane-layout-bindings'

export type TerminalPaneCloseTarget = {
  paneId: number
  leafId: string
  /** The terminal this close would stop; null when there is none to ask about. */
  ptyId: string | null
  /** The pane is not attached: `ptyId` is only its saved terminal. */
  unbound: boolean
  /** The pane still shows the terminal it showed when captured. */
  isCurrent: () => boolean
  /** No other pane stays once this window's closes in flight land. */
  isLastPane: () => boolean
}

function canRetireSavedPty(
  state: AppState,
  tabId: string,
  ptyId: string,
  worktreeId: string | null,
  owner: TerminalHostOwnership
): boolean {
  const plan = buildTerminalTabRetirementPlan(state, tabId)
  const environmentId = parseRemoteRuntimePtyId(ptyId)?.environmentId?.trim()
  const identity = getTerminalPtyOwnershipIdentity(state, ptyId, worktreeId)
  const isIdentity = (id: string): boolean =>
    getTerminalPtyOwnershipIdentity(state, id, worktreeId) === identity
  return (
    plan.localOrSshPtyIds.some(isIdentity) ||
    (environmentId !== undefined &&
      owner.kind === 'runtime' &&
      owner.runtimeEnvironmentId === environmentId &&
      plan.runtimeTerminals.some((terminal) => isIdentity(terminal.ptyId)))
  )
}

/** Pins a close request to the pane and terminal it was made for; undefined when the pane is gone. */
export function captureTerminalPaneCloseTarget(
  controller: Pick<TerminalPaneBindingController, 'managerRef' | 'paneTransportsRef' | 'tabId'>,
  paneId: number,
  getState: () => AppState
): TerminalPaneCloseTarget | undefined {
  const { managerRef, paneTransportsRef, tabId } = controller
  const manager = managerRef.current
  const leafId = manager?.getPanes().find((pane) => pane.id === paneId)?.leafId
  if (!manager || !leafId) {
    return undefined
  }
  const state = getState()
  const transport = paneTransportsRef.current.get(paneId)
  const original = locateTerminalTab(state.tabsByWorktree, tabId)
  const worktreeId = original?.worktreeId ?? null
  const boundPtyId = transport?.getPtyId() ?? null
  const savedPtyId = state.terminalLayoutsByTabId[tabId]?.ptyIdsByLeafId?.[leafId] ?? null
  const owner = resolveTerminalHostOwnership(state, worktreeId, 'teardown')
  const unbound =
    !boundPtyId &&
    transport !== undefined &&
    savedPtyId !== null &&
    canRetireSavedPty(state, tabId, savedPtyId, worktreeId, owner)
  const ptyId = boundPtyId ?? (unbound ? savedPtyId : null)
  const identities = new Set(
    [boundPtyId, savedPtyId]
      .filter((id) => id !== null)
      .map((id) => getTerminalPtyOwnershipIdentity(state, id, worktreeId))
  )
  const environmentId =
    (ptyId && parseRemoteRuntimePtyId(ptyId)?.environmentId?.trim()) || owner.runtimeEnvironmentId
  const pairingRevision = environmentId ? getRuntimeEnvironmentRevision(environmentId) : undefined

  const isCurrent = (): boolean => {
    const current = getState()
    const tab = locateTerminalTab(current.tabsByWorktree, tabId)
    const currentOwner = resolveTerminalHostOwnership(current, worktreeId, 'teardown')
    const currentSavedPtyId = current.terminalLayoutsByTabId[tabId]?.ptyIdsByLeafId?.[leafId]
    // An empty id is only a terminal that ended or is reconnecting; another id is another terminal.
    const isOriginalPty = (id: string | null | undefined): boolean =>
      !id ||
      identities.size === 0 ||
      identities.has(getTerminalPtyOwnershipIdentity(current, id, worktreeId))
    return (
      managerRef.current === manager &&
      manager.getPanes().some((pane) => pane.id === paneId && pane.leafId === leafId) &&
      // Only a restart replaces the transport, and it can keep the PTY id.
      paneTransportsRef.current.get(paneId) === transport &&
      tab?.worktreeId === original?.worktreeId &&
      (tab?.tab.generation ?? 0) === (original?.tab.generation ?? 0) &&
      currentOwner.kind === owner.kind &&
      currentOwner.runtimeEnvironmentId === owner.runtimeEnvironmentId &&
      (!environmentId || getRuntimeEnvironmentRevision(environmentId) === pairingRevision) &&
      isOriginalPty(transport?.getPtyId()) &&
      isOriginalPty(currentSavedPtyId) &&
      // A saved terminal is known only by its row and binding, so both must still stand.
      (!unbound || (!!currentSavedPtyId && tab?.tab.createdAt === original?.tab.createdAt))
    )
  }

  return {
    paneId,
    leafId,
    ptyId,
    unbound,
    isCurrent,
    isLastPane: () => {
      const others = manager.getPanes().filter((pane) => pane.id !== paneId)
      const otherLeafIds = others.map((pane) => pane.leafId)
      return panesLeftAfterPendingCloses(tabId, otherLeafIds) === 0
    }
  }
}
