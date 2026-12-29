import { isForeignMachineCodexPtyId } from '@/lib/agent-session/accounts/codex-pane-selection-lane'
import type { HostPtyEvidence } from '@/lib/agent-session/hibernation/agent-hibernation-host-evidence'
import { toRuntimePtyId } from '@/lib/agent-session/hibernation/agent-hibernation-pane-eligibility'
import type { CodexRestartConsent } from '@/store/terminals/terminal-contracts'
import type { AppState } from '@/store/types'
import type { RuntimeTerminalAttention } from '../../../../../shared/terminal/runtime/runtime-terminal-contracts'
import { makePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { collectCodexBulkHostAttention } from './codex-bulk-restart-scope'

export type CodexClaimHostCheck = {
  /** The very consent the host was asked for: a cancel, retarget or new request replaces it. */
  consent: CodexRestartConsent
  /** Null when the host did not vouch for the pane. */
  attention: RuntimeTerminalAttention | null
}

/** The consent of a queued pane agreed to as idle: its host is asked again right before it restarts, since a phone can take the pane up while it waits. */
export function codexConsentDueHostCheck(
  state: Pick<AppState, 'codexRestartNoticeByPtyId' | 'pendingPaneAccountRestarts'>,
  ptyId: string
): CodexRestartConsent | null {
  const consent = state.codexRestartNoticeByPtyId[ptyId]?.restartConsent
  return state.pendingPaneAccountRestarts[ptyId] === 'codex' &&
    consent &&
    !consent.wasBusyOrUncertain
    ? consent
    : null
}

type HostAttention = Pick<HostPtyEvidence, 'attentionByWorktreeId'>
const runtimeAnswersInFlight = new Map<string, Promise<HostAttention>>()

/** A runtime host lists a whole workspace per question, so a batch's panes share the one in flight. */
function askRuntimeHost(state: AppState, worktreeId: string): Promise<HostAttention> {
  const inFlight = runtimeAnswersInFlight.get(worktreeId)
  if (inFlight) {
    return inFlight
  }
  const answer = collectCodexBulkHostAttention(state, worktreeId).finally(() =>
    runtimeAnswersInFlight.delete(worktreeId)
  )
  runtimeAnswersInFlight.set(worktreeId, answer)
  return answer
}

export async function checkCodexClaimHost(
  state: AppState,
  consent: CodexRestartConsent,
  worktreeId: string
): Promise<CodexClaimHostCheck> {
  const { originalPtyId, tabId, leafId } = consent
  if (leafId === null) {
    return { consent, attention: null }
  }
  const { attentionByWorktreeId } = isForeignMachineCodexPtyId(originalPtyId)
    ? await askRuntimeHost(state, worktreeId)
    : await collectCodexBulkHostAttention(state, worktreeId, makePaneKey(tabId, leafId))
  return {
    consent,
    attention: attentionByWorktreeId[worktreeId]?.[toRuntimePtyId(originalPtyId)] ?? null
  }
}
