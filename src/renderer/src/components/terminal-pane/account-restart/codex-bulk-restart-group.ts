import {
  codexDestinationAccountKey,
  isCodexNoticeInSelectionScope,
  resolveCodexBulkRuntimeLaneKey,
  type CodexRestartSelectionScope
} from '@/components/status-bar/accounts/codex-restart-status-summary'
import { ownWorkspaceEntries } from '@/lib/workspace/ownership/own-workspace-entries'
import type { CodexRestartNotice } from '@/store/terminals/terminal-contracts'
import type { AppState } from '@/store/types'
import { isTerminalLeafId } from '../../../../../shared/workspace-layout/stable-pane-id'
import { awaitsCodexRestartAnswer } from './codex-restart-notice-state'

export type CodexBulkRestartCandidate = {
  ptyId: string
  runtimeLaneKey: string
  worktreeId: string
  tabId: string
  leafId: string | null
  startupCwd: string | null
  shellOverride?: string
}

export type CodexBulkRestartGroup = {
  destinationAccount: { id?: string | null; label: string }
  destinationKey: string
  candidates: CodexBulkRestartCandidate[]
}

function buildLeafIdByPtyId(
  ptyIdsByLeafId: Record<string, string> | undefined
): ReadonlyMap<string, string> | null {
  if (!ptyIdsByLeafId) {
    return null
  }
  const byPtyId = new Map<string, string>()
  for (const [leafId, boundPtyId] of Object.entries(ptyIdsByLeafId)) {
    if (isTerminalLeafId(leafId) && !byPtyId.has(boundPtyId)) {
      byPtyId.set(boundPtyId, leafId)
    }
  }
  return byPtyId
}

/** Collects owned-workspace panes matching originPtyId's provider, destination account, and runtime+selection lane. */
export function collectCodexBulkRestartGroup(
  state: AppState,
  originPtyId: string
): CodexBulkRestartGroup | null {
  const originNotice = state.codexRestartNoticeByPtyId[originPtyId]
  if (!originNotice || !awaitsCodexRestartAnswer(originNotice)) {
    return null
  }
  const runtimeLaneKey = resolveCodexBulkRuntimeLaneKey(originPtyId, originNotice.laneKey)
  if (!runtimeLaneKey) {
    return null
  }
  const destinationKey = codexDestinationAccountKey(originNotice)
  return {
    destinationAccount: noticeDestinationAccount(originNotice),
    destinationKey,
    candidates: collectAwaitingCandidates(
      state,
      (notice, laneKey) =>
        laneKey === runtimeLaneKey && codexDestinationAccountKey(notice) === destinationKey
    )
  }
}

/** Collects every pane an account selection governs, across workspaces; null when none awaits an answer. */
export function collectCodexSelectionRestartGroup(
  state: AppState,
  scope: CodexRestartSelectionScope
): CodexBulkRestartGroup | null {
  const candidates = collectAwaitingCandidates(state, (notice) =>
    isCodexNoticeInSelectionScope(notice, scope)
  )
  const notice = candidates[0] && state.codexRestartNoticeByPtyId[candidates[0].ptyId]
  return notice
    ? {
        destinationAccount: noticeDestinationAccount(notice),
        destinationKey: scope.destinationKey,
        candidates
      }
    : null
}

function noticeDestinationAccount(
  notice: CodexRestartNotice
): CodexBulkRestartGroup['destinationAccount'] {
  return {
    ...(notice.nextAccountId === undefined ? {} : { id: notice.nextAccountId }),
    label: notice.nextAccountLabel
  }
}

function collectAwaitingCandidates(
  state: AppState,
  matches: (notice: CodexRestartNotice, runtimeLaneKey: string) => boolean
): CodexBulkRestartCandidate[] {
  const candidates: CodexBulkRestartCandidate[] = []
  const seenPtyIds = new Set<string>()
  for (const [worktreeId, tabs] of ownWorkspaceEntries(state.tabsByWorktree)) {
    for (const tab of tabs) {
      let leafIdByPtyId: ReadonlyMap<string, string> | null | undefined
      for (const ptyId of state.ptyIdsByTabId[tab.id] ?? []) {
        if (seenPtyIds.has(ptyId)) {
          continue
        }
        const notice = state.codexRestartNoticeByPtyId[ptyId]
        if (!notice || !awaitsCodexRestartAnswer(notice)) {
          continue
        }
        const runtimeLaneKey = resolveCodexBulkRuntimeLaneKey(ptyId, notice.laneKey)
        if (!runtimeLaneKey || !matches(notice, runtimeLaneKey)) {
          continue
        }
        seenPtyIds.add(ptyId)
        if (leafIdByPtyId === undefined) {
          const layout = state.terminalLayoutsByTabId[tab.id]
          leafIdByPtyId = buildLeafIdByPtyId(layout?.ptyIdsByLeafId)
        }
        candidates.push({
          ptyId,
          runtimeLaneKey,
          worktreeId,
          tabId: tab.id,
          leafId: leafIdByPtyId?.get(ptyId) ?? null,
          startupCwd: tab.startupCwd ?? null,
          shellOverride: tab.shellOverride
        })
      }
    }
  }
  return candidates
}
