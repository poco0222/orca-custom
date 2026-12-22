import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store/index'
import {
  isOrcaHookContentApproved,
  isOrcaHookRepoIdOnSeveralHosts
} from '../../../../../shared/workspace-setup/hooks/orca-hook-trust-entries'
import {
  hostReadsDesktopHookTrust,
  isDesktopHookRepoTrusted
} from '@/runtime/repo-hooks/hook-script-confirmation'
import {
  confirmCreatedWorktreeSetupContent,
  ensureHooksApproved,
  type HookTrustApproval
} from '@/runtime/repo-hooks/ensure-hooks-confirmed'
import type { AutomationSaveContext } from './automation-save-context'
import type { Automation } from '../../../../../shared/automations/automation-definition'
import type { AutomationUsageSummary } from '../../../../../shared/automations/history/automation-usage-summary'
import { getAutomationRunRepoId } from '../../../../../shared/automations/history/automation-run-identity'
import type { SetupDecision, SetupTrustMismatch } from '../../../../../shared/worktree/create-types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'

type SetupReviewSaveContext = {
  local: Pick<AutomationSaveContext['local'], 'targetEdited' | 'editingRowKey'>
  list: Pick<AutomationSaveContext['list'], 'visibleRows'>
}

/** Runs create from the automation's base, so approve the orca.yaml there, not the project checkout's. */
export function approveAutomationSetup(
  repoId: string,
  hostId: ExecutionHostId | undefined,
  baseBranch: string | null | undefined,
  review?: 'automation'
): Promise<HookTrustApproval> {
  const createSource = { kind: 'base' as const, baseBranch: baseBranch?.trim() || undefined }
  return ensureHooksApproved(
    useAppStore.getState,
    repoId,
    'setup',
    hostId,
    undefined,
    undefined,
    undefined,
    createSource,
    'automation',
    review
  )
}

/** A skipped setup still waiting for approval. */
export type PendingAutomationSetupReview = { content: SetupTrustMismatch | null }

type ReviewedAutomation = Pick<
  Automation,
  'projectId' | 'runContext' | 'setupDecision' | 'setupTrustHash' | 'workspaceMode'
>

/** 'approved' once later runs would run the skipped content; null when that can't be told. */
export function automationRunSetupReview(
  automation: ReviewedAutomation,
  skipped: { skipped: boolean; content?: SetupTrustMismatch | null }
): PendingAutomationSetupReview | 'approved' | null {
  if (
    !skipped.skipped ||
    automation.workspaceMode !== 'new_per_run' ||
    automation.setupDecision !== 'run'
  ) {
    return null
  }
  const content = skipped.content ?? null
  if (automation.setupTrustHash) {
    return content?.contentHash === automation.setupTrustHash ? 'approved' : { content }
  }
  // An unpinned run relies on the project's trust on its host.
  return content && (projectTrustsSetup(automation, content.contentHash) ? 'approved' : { content })
}

function projectTrustsSetup(automation: ReviewedAutomation, contentHash: string): boolean {
  const state = useAppStore.getState()
  const repoId = getAutomationRunRepoId(automation)
  const hostId = automation.runContext?.hostId
  return (
    hostReadsDesktopHookTrust(state, repoId, hostId) &&
    !isOrcaHookRepoIdOnSeveralHosts(state.repos, repoId) &&
    (isDesktopHookRepoTrusted(state, repoId, 'automation', 'setup', hostId) ||
      isOrcaHookContentApproved(state.trustedOrcaHooks, repoId, 'setup', contentHash))
  )
}

export function pendingAutomationSetupReviewFromSummary(
  automation: ReviewedAutomation,
  summary: AutomationUsageSummary | null
): PendingAutomationSetupReview | null {
  const review = automationRunSetupReview(automation, {
    skipped: summary?.lastRunSetupSkipped === true,
    content: summary?.lastRunSetupSkippedContent
  })
  return review === 'approved' ? null : review
}

/**
 * Show the skipped setup commands; trusting the repo lets later runs use its setup. Nothing
 * runs now, and a declined review leaves the automation unchanged.
 */
export async function reviewAutomationSkippedSetup(
  automation: Pick<Automation, 'projectId' | 'runContext'>,
  content: SetupTrustMismatch,
  saveSetupTrustHash: (setupTrustHash: string | undefined) => Promise<boolean>
): Promise<void> {
  const approval = await confirmCreatedWorktreeSetupContent(
    useAppStore.getState,
    getAutomationRunRepoId(automation),
    content.scriptContent,
    automation.runContext?.hostId,
    'automation'
  )
  if (approval.decision !== 'run' || approval.approvedContentHash === undefined) {
    return
  }
  if (
    await saveSetupTrustHash(
      automationSetupPin(
        getAutomationRunRepoId(automation),
        automation.runContext?.hostId,
        approval
      )
    )
  ) {
    toast.success(
      translate(
        'automations.setupTrust.approved',
        'Setup approved. Later runs of this automation will run it.'
      )
    )
  }
}

/**
 * A save's setup approval: prompt when the target or setup choice changed, else re-review a skipped run.
 * Approvals that don't trust the repo, such as empty setup or a project on two hosts, keep a content pin.
 */
export async function confirmAutomationSaveSetup(
  context: SetupReviewSaveContext,
  args: {
    prompt: boolean
    repoId: string
    hostId: ExecutionHostId | undefined
    /** The base this save persists, which an edit may have just changed. */
    baseBranch: string | null | undefined
    setupDecision: SetupDecision | undefined
    automation: Automation | null
  }
): Promise<{ trust: HookTrustApproval | null; setupTrustHash: string | undefined }> {
  const trust = args.prompt
    ? await approveAutomationSetup(args.repoId, args.hostId, args.baseBranch)
    : null
  const reviewTrust = trust
    ? null
    : await reconfirmSkippedSetup(
        context,
        args.setupDecision,
        args.automation,
        args.hostId,
        args.baseBranch
      )
  const approval = trust ?? reviewTrust
  if (approval?.skipReason === 'inspection-failed') {
    throw new Error(
      translate(
        'components.newWorkspace.setupCheckFailed',
        'Could not check setup configuration. Try again.'
      )
    )
  }
  if (approval?.projectSetupApproved) {
    // Project approval stays revocable, so it neither creates nor replaces a saved pin.
    return {
      trust: approval,
      setupTrustHash: context.local.targetEdited ? undefined : args.automation?.setupTrustHash
    }
  }
  return {
    trust: approval,
    setupTrustHash: approval ? automationSetupPin(args.repoId, args.hostId, approval) : undefined
  }
}

/** Only a repo its host trusts runs later setup unpinned; any other approval keeps its content pin. */
function automationSetupPin(
  repoId: string,
  hostId: ExecutionHostId | undefined,
  approval: HookTrustApproval
): string | undefined {
  return approval.repoWideTrusted &&
    hostReadsDesktopHookTrust(useAppStore.getState(), repoId, hostId)
    ? undefined
    : approval.approvedContentHash
}

/**
 * Saving an automation whose last run skipped changed setup re-confirms that setup: the skipped
 * content when the host recorded it, else the content at the automation's base.
 */
async function reconfirmSkippedSetup(
  context: SetupReviewSaveContext,
  setupDecision: SetupDecision | undefined,
  automation: Automation | null,
  hostId: ExecutionHostId | undefined,
  baseBranch: string | null | undefined
): Promise<HookTrustApproval | null> {
  // A changed target or setup choice was just confirmed by the regular save prompt.
  if (context.local.targetEdited || setupDecision !== 'run' || !automation) {
    return null
  }
  const { editingRowKey } = context.local
  const summary = context.list.visibleRows.find((row) => row.key === editingRowKey)?.usageSummary
  const review = pendingAutomationSetupReviewFromSummary(automation, summary ?? null)
  if (!review) {
    return null
  }
  const repoId = getAutomationRunRepoId(automation)
  const approval = review.content
    ? await confirmCreatedWorktreeSetupContent(
        useAppStore.getState,
        repoId,
        review.content.scriptContent,
        hostId,
        'automation'
      )
    : await approveAutomationSetup(repoId, hostId, baseBranch, 'automation')
  return approval.decision === 'run' || approval.skipReason === 'inspection-failed'
    ? approval
    : null
}
