import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import type { AppState } from '@/store/types'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import {
  getRepoExecutionHostId,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import {
  approvedOrcaHookContentHashes,
  canUseRepoWideTrust,
  isOrcaHookRepoIdOnSeveralHosts,
  isOrcaHookRepoTrusted,
  type OrcaHookTrustKind
} from '../../../../shared/workspace-setup/hooks/orca-hook-trust-entries'
import { MODAL_DISMISSED_KEY } from '@/store/slices/ui/modal-slot-dismissal'
import { hashOrcaHookScript } from './orca-hook-trust'
import { findHookRepo } from './hook-owner-resolution'

export const HOOK_SKIPPED_WARNING_TOAST_MS = 15_000

export function showHookSkippedWarningToast(args: {
  message: string
  description?: string
  action?: { label: string; onClick: () => void }
  secondaryAction?: { label: string; onClick: () => void }
}): void {
  toast.warning(args.message, {
    duration: HOOK_SKIPPED_WARNING_TOAST_MS,
    ...(args.description ? { description: args.description } : {}),
    ...(args.action ? { action: args.action } : {}),
    ...(args.secondaryAction ? { cancel: args.secondaryAction } : {})
  })
}

export function showOrcaYamlReviewInspectionError(): void {
  toast.error(
    translate('worktree.archiveTrust.inspectionFailed', "Couldn't load orca.yaml for approval."),
    {
      description: translate(
        'worktree.archiveTrust.inspectionFailedDescription',
        'Check that the repository host is reachable and orca.yaml is valid, then try again.'
      )
    }
  )
}

export type HookTrustContext = 'workspace' | 'vm' | 'automation'
export type SkippedSetupReview = 'created-branch' | 'automation' | 'deleted-archive' | 'settings'

export function usesVersionedHookTrust(
  state: AppState,
  repoId: string,
  context: HookTrustContext
): boolean {
  return context === 'vm' || isOrcaHookRepoIdOnSeveralHosts(state.repos, repoId)
}

/** The folder every workspace shares, where a folder owner's archive runs. */
function sharedArchiveFolder(
  state: Pick<AppState, 'repos' | 'projectGroups'>,
  repoId: string,
  scriptKind: OrcaHookTrustKind | undefined,
  hostId: ExecutionHostId | undefined
): string | null {
  if (scriptKind !== 'archive') {
    return null
  }
  const owner = findHookRepo(state, repoId, hostId)
  return owner?.kind === 'folder' ? owner.path : null
}

export function isDesktopHookRepoTrusted(
  state: Pick<AppState, 'repos' | 'projectGroups' | 'trustedOrcaHooks'>,
  repoId: string,
  context: HookTrustContext,
  scriptKind?: OrcaHookTrustKind,
  hostId?: ExecutionHostId
): boolean {
  // Approved setup covers only the commands that were shown, so changed ones prompt again.
  return context === 'vm' || scriptKind === 'setup'
    ? canUseRepoWideTrust(state.trustedOrcaHooks, state.repos, repoId)
    : isOrcaHookRepoTrusted(state.trustedOrcaHooks, state.repos, repoId, {
        sharedFolderArchive: sharedArchiveFolder(state, repoId, scriptKind, hostId) !== null
      })
}

/** Paired and VM hosts can't read this desktop's trust, so they need the approved content's hash. */
export function hostReadsDesktopHookTrust(
  state: Pick<AppState, 'repos' | 'projectGroups'>,
  repoId: string,
  hostId?: ExecutionHostId,
  context: HookTrustContext = 'workspace'
): boolean {
  if (context === 'vm') {
    return false
  }
  // A web client's trust is its paired host's own.
  if (isWebClientLocation()) {
    return true
  }
  const repo = findHookRepo(state, repoId, hostId)
  const host = hostId ?? (repo ? getRepoExecutionHostId(repo) : undefined)
  return parseExecutionHostId(host)?.kind !== 'runtime'
}

/** Trusted scripts skip inspection unless the host needs their content's hash. */
export function hookRunsWithoutInspection(
  state: Pick<AppState, 'repos' | 'projectGroups' | 'trustedOrcaHooks'>,
  repoId: string,
  context: HookTrustContext,
  scriptKind: OrcaHookTrustKind,
  hostId?: ExecutionHostId
): boolean {
  return (
    isDesktopHookRepoTrusted(state, repoId, context, scriptKind, hostId) &&
    (scriptKind !== 'setup' || hostReadsDesktopHookTrust(state, repoId, hostId, context))
  )
}

const NEVER_CANCEL_TRUST_CHECK = (): boolean => false

export type HookTrustSkipReason = 'declined' | 'inspection-failed' | 'cancelled'

/** A run carries the approved content's hash (empty content included) unless the host trusts the whole repo itself. */
export type HookTrustApproval = {
  decision: 'run' | 'skip'
  approvedContentHash?: string
  /** Earlier setup approvals the host may also match; absent when the user approved only what was shown. */
  approvedContentHashes?: readonly string[]
  /** The whole repo is trusted, even if a hash is also returned. */
  repoWideTrusted?: true
  /** Setup already approved for the project, which the host can check and the user can revoke. */
  projectSetupApproved?: true
  skipReason?: HookTrustSkipReason
  /** True when inspection confirmed a non-empty shared script before skipping. */
  hasSharedScript?: boolean
}

export const SKIP: HookTrustApproval = { decision: 'skip' }
export const RUN_ANY: HookTrustApproval = { decision: 'run' }
export const RUN_TRUSTED_REPO: HookTrustApproval = { decision: 'run', repoWideTrusted: true }

export function skipHookApproval(
  skipReason: HookTrustSkipReason,
  options?: { hasSharedScript?: boolean }
): HookTrustApproval {
  return {
    decision: 'skip',
    skipReason,
    ...(options?.hasSharedScript ? { hasSharedScript: true } : {})
  }
}

export const HOOK_TRUST_ABORTED = Symbol('hook-trust-aborted')

export function raceHookTrustAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal
): Promise<T | typeof HOOK_TRUST_ABORTED> {
  if (!signal) {
    return promise
  }
  if (signal.aborted) {
    return Promise.resolve(HOOK_TRUST_ABORTED)
  }
  return new Promise<T | typeof HOOK_TRUST_ABORTED>((resolve, reject) => {
    const onAbort = (): void => resolve(HOOK_TRUST_ABORTED)
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (err) => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      }
    )
  })
}

export async function confirmScriptContent(
  state: AppState,
  repoId: string,
  scriptKind: OrcaHookTrustKind,
  scriptContent: string,
  hostId?: ExecutionHostId,
  isCancelled: () => boolean = NEVER_CANCEL_TRUST_CHECK,
  signal?: AbortSignal,
  skippedSetupReview?: SkippedSetupReview,
  context: HookTrustContext = 'workspace'
): Promise<HookTrustApproval> {
  if (isCancelled() || signal?.aborted) {
    return skipHookApproval('cancelled')
  }
  const trustCheckKind: OrcaHookTrustKind =
    skippedSetupReview === 'settings' ? 'archive' : scriptKind
  if (isDesktopHookRepoTrusted(state, repoId, context, trustCheckKind, hostId)) {
    return scriptKind === 'setup' && !hostReadsDesktopHookTrust(state, repoId, hostId, context)
      ? { ...RUN_TRUSTED_REPO, approvedContentHash: await hashOrcaHookScript(scriptContent) }
      : RUN_TRUSTED_REPO
  }

  const versionOnly = usesVersionedHookTrust(state, repoId, context)
  const contentHash = await hashOrcaHookScript(scriptContent)
  if (isCancelled() || signal?.aborted) {
    return skipHookApproval('cancelled')
  }
  const approved: HookTrustApproval = { decision: 'run', approvedContentHash: contentHash }
  const existingHashes = approvedOrcaHookContentHashes(state.trustedOrcaHooks, repoId, scriptKind)
  const approvedWithEarlier: HookTrustApproval =
    scriptKind === 'setup' && existingHashes.length > 0
      ? { ...approved, approvedContentHashes: existingHashes }
      : approved
  const sharedFolder = sharedArchiveFolder(state, repoId, scriptKind, hostId)
  if (!scriptContent) {
    return approved
  }
  // A folder archive's own approval of this content still counts, as on the phone.
  if (
    skippedSetupReview !== 'settings' &&
    (versionOnly ||
      sharedFolder !== null ||
      (scriptKind === 'setup' && skippedSetupReview !== 'automation')) &&
    existingHashes.includes(contentHash)
  ) {
    return scriptKind === 'setup' &&
      !versionOnly &&
      hostReadsDesktopHookTrust(state, repoId, hostId, context)
      ? { ...approvedWithEarlier, projectSetupApproved: true }
      : approvedWithEarlier
  }

  const repo = findHookRepo(state, repoId, hostId)
  const repoName = repo?.displayName ?? 'this repository'
  const previouslyApproved = versionOnly && existingHashes.length > 0

  let cancelledByAbort = false
  const decision = await new Promise<'run' | 'trust' | 'skip'>((resolve) => {
    let settled = false
    const settle = (decision: 'run' | 'trust' | 'skip'): void => {
      if (settled) {
        return
      }
      settled = true
      signal?.removeEventListener('abort', cancel)
      resolve(decision)
    }
    const cancel = (): void => {
      // Eviction settles first, so an abort can only close this prompt.
      if (settled) {
        return
      }
      cancelledByAbort = true
      settle('skip')
      state.closeModal()
    }
    signal?.addEventListener('abort', cancel, { once: true })
    state.openModal('confirm-orca-yaml-hooks', {
      repoId,
      repoName,
      scriptKind,
      scriptContent,
      contentHash,
      previouslyApproved,
      versionOnly,
      repoWideTrust: !isOrcaHookRepoIdOnSeveralHosts(state.repos, repoId),
      automation: context === 'automation',
      ...(sharedFolder ? { sharedFolder } : {}),
      ...(skippedSetupReview ? { skippedSetupReview } : {}),
      onResolve: settle,
      // Why: eviction must fail closed without stranding the singleton trust queue.
      [MODAL_DISMISSED_KEY]: () => settle('skip')
    })
  })
  if (decision === 'trust' && !versionOnly) {
    // The hash covers this run even if the host has not saved the new trust yet.
    return scriptKind === 'setup' ? { ...RUN_TRUSTED_REPO, ...approved } : RUN_TRUSTED_REPO
  }
  return decision !== 'skip'
    ? versionOnly
      ? approvedWithEarlier
      : approved
    : skipHookApproval(cancelledByAbort || isCancelled() ? 'cancelled' : 'declined', {
        hasSharedScript: true
      })
}
