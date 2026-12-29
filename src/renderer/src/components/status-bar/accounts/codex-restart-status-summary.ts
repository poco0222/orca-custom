import { awaitsCodexRestartAnswer } from '@/components/terminal-pane/account-restart/codex-restart-notice-state'
import { isLocalCodexSelectionLaneKey } from '@/lib/agent-session/accounts/codex-pane-selection-lane'
import { ownWorkspaceEntries } from '@/lib/workspace/ownership/own-workspace-entries'
import type { CodexRestartNotice } from '@/store/terminals/terminal-contracts'
import type { AppState } from '@/store/types'
import {
  isRemoteRuntimePtyId,
  parseRemoteRuntimePtyId
} from '../../../../../shared/remote-runtime/remote-runtime-pty-id'
import { parseAppSshPtyId } from '../../../../../shared/remote-runtime/ssh/ssh-pty-id'

type TabLookup = Record<string, { id: string }[]>

type CodexRestartIndexInput = {
  tabsByWorktree: TabLookup
  ptyIdsByTabId: Record<string, string[]>
  codexRestartNoticeByPtyId: Record<string, CodexRestartNotice | undefined>
}

/** The panes one account selection governs, and the account it now names. */
export type CodexRestartSelectionScope = {
  isLaneInScope: (laneKey: string) => boolean
  destinationKey: string
}

type LocatedCodexRestartNotice = { notice: CodexRestartNotice; worktreeId: string }

type SharedCodexRestartIndex = {
  located: readonly LocatedCodexRestartNotice[]
  bulkGroupCountByPtyId: ReadonlyMap<string, number>
}

const EMPTY_SHARED_CODEX_RESTART_INDEX: SharedCodexRestartIndex = {
  located: [],
  bulkGroupCountByPtyId: new Map()
}

/** Intersects PTY execution runtime owner with recorded selection lane; missing/unsupported owners fail closed to null. */
export function resolveCodexBulkRuntimeLaneKey(
  ptyId: string,
  noticeLaneKey?: string
): string | null {
  const laneKey = noticeLaneKey?.trim()
  if (!laneKey) {
    return null
  }
  if (parseAppSshPtyId(ptyId) !== null) {
    return null
  }
  if (isRemoteRuntimePtyId(ptyId)) {
    const environmentId = parseRemoteRuntimePtyId(ptyId)?.environmentId?.trim()
    return environmentId ? `remote:${environmentId}|${laneKey}` : null
  }
  return isLocalCodexSelectionLaneKey(laneKey) ? `local|${laneKey}` : null
}

/** Stable grouping key for a notice's destination account (never merges distinct IDs sharing an email label). */
export function codexDestinationAccountKey(
  notice: Pick<CodexRestartNotice, 'nextAccountId' | 'nextAccountLabel'>
): string {
  return notice.nextAccountId !== undefined
    ? `id:${notice.nextAccountId === null ? '__default__' : notice.nextAccountId}`
    : `label:${notice.nextAccountLabel}`
}

export function isCodexNoticeInSelectionScope(
  notice: Pick<CodexRestartNotice, 'laneKey' | 'nextAccountId' | 'nextAccountLabel'>,
  scope: CodexRestartSelectionScope
): boolean {
  return (
    notice.laneKey !== undefined &&
    scope.isLaneInScope(notice.laneKey) &&
    codexDestinationAccountKey(notice) === scope.destinationKey
  )
}

function buildSharedCodexRestartIndex({
  tabsByWorktree,
  ptyIdsByTabId,
  codexRestartNoticeByPtyId
}: CodexRestartIndexInput): SharedCodexRestartIndex {
  const located: LocatedCodexRestartNotice[] = []
  const groupKeyByPtyId = new Map<string, string>()
  const groupCounts = new Map<string, number>()

  for (const [worktreeId, tabs] of ownWorkspaceEntries(tabsByWorktree)) {
    for (const tab of tabs) {
      for (const ptyId of ptyIdsByTabId[tab.id] ?? []) {
        const notice = codexRestartNoticeByPtyId[ptyId]
        if (!notice || !awaitsCodexRestartAnswer(notice) || groupKeyByPtyId.has(ptyId)) {
          continue
        }
        const runtimeLaneKey = resolveCodexBulkRuntimeLaneKey(ptyId, notice.laneKey)
        if (!runtimeLaneKey) {
          continue
        }
        const groupKey = `${runtimeLaneKey}\0${codexDestinationAccountKey(notice)}`
        groupKeyByPtyId.set(ptyId, groupKey)
        groupCounts.set(groupKey, (groupCounts.get(groupKey) ?? 0) + 1)
        located.push({ notice, worktreeId })
      }
    }
  }

  const bulkGroupCountByPtyId = new Map<string, number>()
  for (const [ptyId, groupKey] of groupKeyByPtyId) {
    bulkGroupCountByPtyId.set(ptyId, groupCounts.get(groupKey) ?? 1)
  }
  return { located, bulkGroupCountByPtyId }
}

let cachedNotices: AppState['codexRestartNoticeByPtyId'] | undefined
let cachedTabs: AppState['tabsByWorktree'] | undefined
let cachedPtys: AppState['ptyIdsByTabId'] | undefined
let cachedIndex: SharedCodexRestartIndex | undefined

/** Single shared memoized snapshot over (codexRestartNoticeByPtyId, tabsByWorktree, ptyIdsByTabId). */
export function getSharedCodexRestartIndex(
  state: Pick<AppState, 'codexRestartNoticeByPtyId' | 'tabsByWorktree' | 'ptyIdsByTabId'>
): SharedCodexRestartIndex {
  const notices = state.codexRestartNoticeByPtyId
  if (cachedNotices === notices && cachedTabs === undefined && cachedIndex) {
    return cachedIndex
  }
  if (cachedNotices !== notices && Object.keys(notices).length === 0) {
    cachedNotices = notices
    cachedTabs = undefined
    cachedPtys = undefined
    cachedIndex = EMPTY_SHARED_CODEX_RESTART_INDEX
    return cachedIndex
  }
  if (
    cachedIndex &&
    cachedNotices === notices &&
    cachedTabs === state.tabsByWorktree &&
    cachedPtys === state.ptyIdsByTabId
  ) {
    return cachedIndex
  }
  cachedNotices = notices
  // Dismissed and scheduled notices no longer depend on tab or PTY membership.
  const needsMembership = Object.values(notices).some(awaitsCodexRestartAnswer)
  cachedIndex = needsMembership
    ? buildSharedCodexRestartIndex({
        tabsByWorktree: state.tabsByWorktree,
        ptyIdsByTabId: state.ptyIdsByTabId,
        codexRestartNoticeByPtyId: notices
      })
    : EMPTY_SHARED_CODEX_RESTART_INDEX
  cachedTabs = needsMembership ? state.tabsByWorktree : undefined
  cachedPtys = needsMembership ? state.ptyIdsByTabId : undefined
  return cachedIndex
}

export function selectCodexRestartScopeCounts(
  state: Pick<AppState, 'codexRestartNoticeByPtyId' | 'tabsByWorktree' | 'ptyIdsByTabId'>,
  scope: CodexRestartSelectionScope | null
): { sessionCount: number; worktreeCount: number } {
  const inScope = scope
    ? getSharedCodexRestartIndex(state).located.filter(({ notice }) =>
        isCodexNoticeInSelectionScope(notice, scope)
      )
    : []
  return {
    sessionCount: inScope.length,
    worktreeCount: new Set(inScope.map(({ worktreeId }) => worktreeId)).size
  }
}

/** Primitive count selector for mounted awaiting Codex restart chips (O(1) per chip against shared memo). */
export function selectCodexBulkRestartPeerCount(
  state: Pick<AppState, 'codexRestartNoticeByPtyId' | 'tabsByWorktree' | 'ptyIdsByTabId'>,
  ptyId: string
): number {
  return getSharedCodexRestartIndex(state).bulkGroupCountByPtyId.get(ptyId) ?? 1
}
