import {
  createAccountRestartStartupLookupCache,
  resolveAgentAccountRestartResumeStartup,
  type AccountRestartStartupLookupCache
} from '@/lib/agent-session/accounts/agent-account-restart-startup'
import { isForeignMachineCodexPtyId } from '@/lib/agent-session/accounts/codex-pane-selection-lane'
import {
  collectHostPtyEvidence,
  type HostPtyEvidence
} from '@/lib/agent-session/hibernation/agent-hibernation-host-evidence'
import { toRuntimePtyId } from '@/lib/agent-session/hibernation/agent-hibernation-pane-eligibility'
import {
  classifyPaneLocalIdleState,
  isHostAttentionBusyForIdlePane
} from '@/lib/provider-accounts/account-switch-prompt'
import { hasRegisteredRuntimeTerminalTab } from '@/runtime/hosted-terminals/mounted-surfaces/mounted-terminal-tab-registry'
import type { AppState } from '@/store/types'
import { makePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { ptyDataHandlers } from '../pty-transport/shutdown/pty-shutdown-data-suspension'
import type { CodexBulkRestartCandidate, CodexBulkRestartGroup } from './codex-bulk-restart-group'

export type CodexBulkCandidateRisk = {
  isFresh: boolean
  isBusy: boolean
  isUncertain: boolean
}

export type CodexBulkCandidateAssessment = CodexBulkCandidateRisk & {
  candidate: CodexBulkRestartCandidate
  wasBusyOrUncertain: boolean
  wasFresh: boolean
}

export type CodexBulkRestartPlan = {
  destinationAccount: { id?: string | null; label: string }
  destinationKey: string
  assessments: CodexBulkCandidateAssessment[]
  worktreeCount: number
  freshCount: number
  busyCount: number
  uncertainCount: number
  /** A restart could stop work or lose a chat, however many workspaces it spans. */
  hasRisk: boolean
  requiresConfirmation: boolean
}

export type FrozenCodexBulkCandidate = {
  ptyId: string
  runtimeLaneKey: string
  worktreeId: string
  tabId: string
  leafId: string | null
  wasBusyOrUncertain: boolean
  wasFresh: boolean
}

export type FrozenCodexBulkRestartSnapshot = {
  /** The pane whose chip asked; null when no pane did, so none takes focus. */
  originPtyId: string | null
  destinationAccount: { id?: string | null; label: string }
  destinationKey: string
  candidates: readonly FrozenCodexBulkCandidate[]
  worktreeCount: number
  freshCount: number
  busyCount: number
  uncertainCount: number
}

const EMPTY_HOST_ATTENTION: Pick<HostPtyEvidence, 'attentionByWorktreeId'> = {
  attentionByWorktreeId: {}
}

export function isUnmountedForeignCodexPane(
  ptyId: string,
  tabId: string,
  worktreeId: string
): boolean {
  return (
    isForeignMachineCodexPtyId(ptyId) &&
    !ptyDataHandlers.has(ptyId) &&
    !hasRegisteredRuntimeTerminalTab(tabId, worktreeId)
  )
}

/** Shared single-pane risk assessment used by both initial gating and confirm-time revalidation. */
export function assessCodexBulkCandidateRisk(
  state: AppState,
  candidate: Omit<CodexBulkRestartCandidate, 'runtimeLaneKey'>,
  lookupCache: AccountRestartStartupLookupCache,
  hostAttention?: Pick<HostPtyEvidence, 'attentionByWorktreeId'>
): CodexBulkCandidateRisk {
  const isFresh =
    candidate.leafId === null ||
    resolveAgentAccountRestartResumeStartup('codex', {
      worktreeId: candidate.worktreeId,
      tabId: candidate.tabId,
      leafId: candidate.leafId,
      shellOverride: candidate.shellOverride,
      startupCwd: candidate.startupCwd,
      lookupCache
    }) === null
  const isUnmountedForeign = isUnmountedForeignCodexPane(
    candidate.ptyId,
    candidate.tabId,
    candidate.worktreeId
  )
  const paneKey = candidate.leafId !== null ? makePaneKey(candidate.tabId, candidate.leafId) : null
  const localState =
    paneKey !== null ? classifyPaneLocalIdleState(state, 'codex', paneKey) : 'uncertain'
  let isBusy = localState === 'busy'
  let isUncertain = localState === 'uncertain' || isUnmountedForeign
  if (hostAttention !== undefined && !isBusy && !isUncertain && paneKey !== null) {
    const attention =
      hostAttention.attentionByWorktreeId[candidate.worktreeId]?.[toRuntimePtyId(candidate.ptyId)]
    if (attention === undefined) {
      isUncertain = true
    } else if (isHostAttentionBusyForIdlePane(state, paneKey, attention)) {
      isBusy = true
    }
  }
  return { isFresh, isBusy, isUncertain }
}

/** Evaluates workspace span, fresh/non-resumable relaunches, and busy/uncertain risk in O(N + R + P). */
export function evaluateCodexBulkRestartPlan(
  state: AppState,
  group: CodexBulkRestartGroup,
  hostAttention?: Pick<HostPtyEvidence, 'attentionByWorktreeId'>
): CodexBulkRestartPlan {
  const lookupCache = createAccountRestartStartupLookupCache(state)
  const worktreeIds = new Set<string>()
  const assessments: CodexBulkCandidateAssessment[] = []
  let freshCount = 0
  let busyCount = 0
  let uncertainCount = 0

  for (const candidate of group.candidates) {
    worktreeIds.add(candidate.worktreeId)
    const risk = assessCodexBulkCandidateRisk(state, candidate, lookupCache, hostAttention)
    freshCount += risk.isFresh ? 1 : 0
    busyCount += risk.isBusy ? 1 : 0
    uncertainCount += risk.isUncertain ? 1 : 0
    assessments.push({
      candidate,
      ...risk,
      wasBusyOrUncertain: risk.isBusy || risk.isUncertain,
      wasFresh: risk.isFresh
    })
  }

  const worktreeCount = worktreeIds.size
  const hasRisk = freshCount > 0 || busyCount > 0 || uncertainCount > 0
  return {
    destinationAccount: group.destinationAccount,
    destinationKey: group.destinationKey,
    assessments,
    worktreeCount,
    freshCount,
    busyCount,
    uncertainCount,
    hasRisk,
    requiresConfirmation: worktreeCount > 1 || hasRisk
  }
}

export async function collectCodexBulkHostAttention(
  state: AppState,
  worktreeId: string,
  onlyPaneKey?: string
): Promise<Pick<HostPtyEvidence, 'attentionByWorktreeId'>> {
  try {
    return await collectHostPtyEvidence(state, worktreeId, onlyPaneKey)
  } catch {
    return EMPTY_HOST_ATTENTION
  }
}

/** Asks each workspace's host about the panes that look idle here; one that does not answer leaves its panes unverified. */
export async function collectCodexIdleCandidateAttention(
  state: AppState,
  candidates: readonly { worktreeId: string; wasBusyOrUncertain: boolean }[]
): Promise<Pick<HostPtyEvidence, 'attentionByWorktreeId'>> {
  const worktreeIds = new Set(
    candidates.filter((c) => !c.wasBusyOrUncertain).map((c) => c.worktreeId)
  )
  const evidence = await Promise.all(
    [...worktreeIds].map((worktreeId) => collectCodexBulkHostAttention(state, worktreeId))
  )
  return {
    attentionByWorktreeId: Object.assign({}, ...evidence.map((e) => e.attentionByWorktreeId))
  }
}

export function freezeCodexBulkRestartSnapshot(
  originPtyId: string | null,
  plan: CodexBulkRestartPlan
): FrozenCodexBulkRestartSnapshot {
  return {
    originPtyId,
    destinationAccount: plan.destinationAccount,
    destinationKey: plan.destinationKey,
    candidates: plan.assessments.map((a) => ({
      ptyId: a.candidate.ptyId,
      runtimeLaneKey: a.candidate.runtimeLaneKey,
      worktreeId: a.candidate.worktreeId,
      tabId: a.candidate.tabId,
      leafId: a.candidate.leafId,
      wasBusyOrUncertain: a.wasBusyOrUncertain,
      wasFresh: a.wasFresh
    })),
    worktreeCount: plan.worktreeCount,
    freshCount: plan.freshCount,
    busyCount: plan.busyCount,
    uncertainCount: plan.uncertainCount
  }
}
