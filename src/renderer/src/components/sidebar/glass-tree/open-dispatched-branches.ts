import { useEffect } from 'react'
import { useAppStore } from '@/store'
import { subscribeAppStoreKeys, useAppStoreKey } from '@/store/use-app-store-keys'
import type { AppState } from '@/store/types'
import { getAgentPaneExecutionHost } from '@/store/slices/agent-status/pane-authority/agent-pane-execution-host'
import { aliasKey, rowIdentities } from '@/runtime/agent-orchestration/orchestration-row-identities'
import { rowOnHost } from '@/runtime/agent-orchestration/remote-row-orchestration'
import { terminalProvenance } from '@/runtime/agent-orchestration/terminal-provenance'
import { canonicalOrchestrationForRow } from '@/runtime/agent-orchestration/visible-agent-orchestration'
import { isExecutionHostAliasForWorktree } from '@/lib/workspace/ownership/worktree-execution-host-alias'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import {
  hasUnsettledOrchestrationDispatch,
  type AgentStatusEntry
} from '../../../../../shared/agent-status/contracts/agent-status-types'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { openWorktreeAgentBranches } from '../workspace-card/activity/worktree-card-agents-expansion-state'

// Outlives the sidebar, like the folds themselves: one dispatch opens its branch once per window.
const handled = new Set<string>()
// The dispatch each session's own host last listed for it, by host and pane.
const listed = new Map<string, string>()
// Dispatches a host listed in place of an earlier one while this window watched: new, however old the turn.
const followUps = new Set<string>()

type Age = 'new' | 'earlier' | 'not-started'

/**
 * Restored rows and a reconnecting host's replay carry the turn's own start, so work already under way when this
 * window opened is not new. A settled turn from before may still be waiting for the dispatch's own turn to begin.
 * A follow-up can join a turn from before; `followUp` is undefined until the session's host lists the dispatch.
 */
function dispatchAge(
  entry: AgentStatusEntry,
  windowOpenedAt: number,
  followUp: boolean | undefined
): Age {
  if (!hasUnsettledOrchestrationDispatch(entry.orchestration)) {
    return 'earlier'
  }
  if (
    !entry.restoredUnconfirmed &&
    (entry.turnStartedAt ?? entry.stateStartedAt) >= windowOpenedAt
  ) {
    return 'new'
  }
  if (entry.state === 'done' || followUp === undefined) {
    return 'not-started'
  }
  if (followUp) {
    return entry.restoredUnconfirmed ? 'not-started' : 'new'
  }
  return 'earlier'
}

/** Notes what the session's host lists now; answers whether `dispatchId` followed another one there. */
function followsUp(state: AppState, paneKey: string, dispatchId: string): boolean | undefined {
  const row = state.agentStatusByPaneKey.projection.row(paneKey)
  const host = getAgentPaneExecutionHost(state, paneKey, row?.entry, row?.tab.ptyId)
  if (!host || host === 'foreign') {
    return false
  }
  const session = `${host}\0${paneKey}`
  const before = listed.get(session)
  const current = canonicalOrchestrationForRow(state, paneKey)?.dispatchId
  // A late reply may still list a dispatch already replaced here.
  if (current && current !== before && !(before && handled.has(current))) {
    listed.set(session, current)
    if (before) {
      handled.add(before)
      followUps.add(current)
    }
  }
  const known = listed.get(session)
  // The status row can name a dispatch before the host's list does.
  return followUps.has(dispatchId) || (known && known !== dispatchId ? undefined : false)
}

/** The host whose card shows this pane: its fold is kept apart from a same-ID copy elsewhere. */
function cardHost(
  state: AppState,
  worktreeId: string,
  paneKey: string
): ExecutionHostId | undefined {
  const row = state.agentStatusByPaneKey.projection.row(paneKey)
  const paneHost = getAgentPaneExecutionHost(state, paneKey, row?.entry, row?.tab.ptyId)
  const copies = Object.values(selectWorktreesByRepo(state) ?? {})
    .flat()
    .filter((worktree) => worktree.id === worktreeId)
  if (copies.length === 1) {
    return copies[0].hostId
  }
  const known = paneHost && paneHost !== 'foreign' ? paneHost : undefined
  const owner = known && copies.find((copy) => isExecutionHostAliasForWorktree(known, copy))
  return owner ? owner.hostId : known
}

function openAncestors(state: AppState, paneKey: string): boolean {
  const { projection } = state.agentStatusByPaneKey
  const worktreeId = projection.rowWorktree(paneKey)
  const parents: string[] = []
  const idleGroups: string[] = []
  let child = paneKey
  let parent = projection.row(child)?.lineage?.parentPaneKey
  while (parent && !parents.includes(parent)) {
    parents.push(parent)
    if (projection.display.children(parent).idle.includes(child)) {
      idleGroups.push(parent)
    }
    child = parent
    parent = projection.row(child)?.lineage?.parentPaneKey
  }
  if (!worktreeId || parents.length === 0) {
    return false
  }
  openWorktreeAgentBranches(worktreeId, cardHost(state, worktreeId, child), parents, idleGroups)
  return true
}

type HostLists = Pick<
  AppState,
  'runtimeAgentOrchestrationByPaneKey' | 'remoteAgentOrchestrationByHost'
>

// Only the two maps: holding the whole state would keep an old one alive.
const pickLists = (state: AppState): HostLists => ({
  runtimeAgentOrchestrationByPaneKey: state.runtimeAgentOrchestrationByPaneKey,
  remoteAgentOrchestrationByHost: state.remoteAgentOrchestrationByHost
})

/** The rows whose context a host listed anew; the store keeps the object of a context that did not change. */
function relistedRows(state: AppState, before: HostLists): Set<string> {
  const rows = new Set<string>()
  const identities = rowIdentities(state)
  const local = state.runtimeAgentOrchestrationByPaneKey
  if (local !== before.runtimeAgentOrchestrationByPaneKey) {
    for (const key of Object.keys(local)) {
      if (local[key] !== before.runtimeAgentOrchestrationByPaneKey[key]) {
        rows.add(identities.aliases.get(aliasKey(LOCAL_EXECUTION_HOST_ID, key)) ?? key)
      }
    }
  }
  const remote = state.remoteAgentOrchestrationByHost
  if (remote !== before.remoteAgentOrchestrationByHost) {
    const terminals = terminalProvenance(state)
    for (const [host, contexts] of Object.entries(remote)) {
      const known = before.remoteAgentOrchestrationByHost[host]
      for (const key of contexts === known ? [] : Object.keys(contexts)) {
        const row = contexts[key] !== known?.[key] && rowOnHost(host, key, identities, terminals)
        if (row) {
          rows.add(row)
        }
      }
    }
  }
  return rows
}

/** Opens the branch of each newly dispatched session. Never moves focus, selection or a fold made by hand since. */
export function watchDispatchedBranches(
  statuses: Pick<AppState['agentStatusByPaneKey'], 'subscribeChanges'>,
  read: () => AppState,
  windowOpenedAt = performance.timeOrigin
): () => void {
  // Dispatches whose turn or parent row has not arrived yet.
  const waiting = new Set<string>()
  const visit = (paneKey: string, state: AppState): void => {
    waiting.delete(paneKey)
    const entry =
      state.agentStatusByPaneKey.projection.row(paneKey)?.entry ??
      state.agentStatusByPaneKey.get(paneKey)
    const dispatchId = entry?.orchestration?.dispatchId
    if (!entry || !dispatchId) {
      return
    }
    const followUp = followsUp(state, paneKey, dispatchId)
    if (handled.has(dispatchId)) {
      return
    }
    const age = dispatchAge(entry, windowOpenedAt, followUp)
    if (age === 'earlier' || (age === 'new' && openAncestors(state, paneKey))) {
      handled.add(dispatchId)
    } else {
      waiting.add(paneKey)
    }
  }
  const sync = (keys: ReadonlySet<string> | null): void => {
    const state = read()
    for (const key of new Set([...(keys ?? state.agentStatusByPaneKey.keys()), ...waiting])) {
      visit(key, state)
    }
  }
  let lists = pickLists(read())
  sync(null)
  const stopRows = statuses.subscribeChanges(sync)
  // A list that only confirms what its rows already say changes no row, yet settles which dispatch came first.
  const stopLists = subscribeAppStoreKeys(
    ['runtimeAgentOrchestrationByPaneKey', 'remoteAgentOrchestrationByHost'],
    () => {
      const state = read()
      const rows = relistedRows(state, lists)
      lists = pickLists(state)
      if (rows.size > 0) {
        sync(rows)
      }
    }
  )
  return () => {
    stopRows()
    stopLists()
  }
}

export function useOpenDispatchedBranches(): void {
  const projection = useAppStoreKey('agentStatusByPaneKey', (statuses) => statuses.projection)
  useEffect(() => watchDispatchedBranches(projection, useAppStore.getState), [projection])
}

export function forgetHandledDispatchesForTests(): void {
  handled.clear()
  listed.clear()
  followUps.clear()
}
