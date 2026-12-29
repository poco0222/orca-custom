import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { workspacePublishingHosts } from '@/store/slices/worktrees/teardown/host-twin-purge-scopes'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { WorkspaceSleepHost } from '../../../../../../shared/workspace/lifecycle/workspace-sleep'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { showWorkspaceListChangedToast } from '../../worktree-list/listing/stale-workspace-list-toast'
import {
  isSameCheckout,
  listWorktreeCopies,
  pinWorktree,
  type ConfirmedWorktree
} from '../confirmed-worktree'
import { collectTwinHostsAlsoSlept } from './sleep-twin-confirmation'
import { runSleepWorktrees } from './sleep-worktree-flow'
import { workspaceSleepTarget } from './workspace-sleep-target'

type ConfirmedSleepCopies = {
  worktreeId: string
  hostIds: ReadonlySet<ExecutionHostId>
  /** Hosts that would be asked to stop terminals or chats. */
  stopHosts: ReadonlySet<string>
  copies: readonly ConfirmedWorktree[]
}

/** The copies a Sleep click named. One id is shared by every host's copy, so ids alone can grow. */
export type ConfirmedSleep = {
  worktrees: readonly Worktree[]
  alsoSleptHostIds: readonly ExecutionHostId[]
  copiesByWorktree: readonly ConfirmedSleepCopies[]
}

function stopHostKey(host: WorkspaceSleepHost): string {
  return host.kind === 'self' ? 'self' : `environment:${host.environmentId}`
}

function captureCopies(state: AppState, worktreeId: string): ConfirmedSleepCopies {
  const target = workspaceSleepTarget(state, worktreeId)
  return {
    worktreeId,
    hostIds: new Set(workspacePublishingHosts(state, worktreeId)),
    stopHosts: new Set(
      'refused' in target ? [] : [target.terminalHost, ...target.chatHosts].map(stopHostKey)
    ),
    copies: listWorktreeCopies(state, worktreeId).map(pinWorktree)
  }
}

export function captureConfirmedSleep(
  state: AppState,
  worktrees: readonly Worktree[]
): ConfirmedSleep {
  return {
    worktrees,
    alsoSleptHostIds: collectTwinHostsAlsoSlept(state, worktrees),
    copiesByWorktree: [...new Set(worktrees.map(({ id }) => id))].map((id) =>
      captureCopies(state, id)
    )
  }
}

function compareCopies(
  confirmed: ConfirmedSleepCopies,
  current: ConfirmedSleepCopies
): 'unchanged' | 'added' | 'replaced' {
  if (confirmed.hostIds.size > 0 && current.hostIds.size === 0) {
    return 'replaced'
  }
  const confirmedCopies = (hostId: ExecutionHostId | undefined): ConfirmedWorktree[] =>
    confirmed.copies.filter((copy) => (copy.hostId ?? 'local') === (hostId ?? 'local'))
  if (
    current.copies.some((copy) => {
      const sameHost = confirmedCopies(copy.hostId)
      return sameHost.length > 0 && !sameHost.some((shown) => isSameCheckout(shown, copy))
    })
  ) {
    return 'replaced'
  }
  // A host that disconnected needs no answer; a host the user was never shown does.
  return [...current.hostIds].every((hostId) => confirmed.hostIds.has(hostId)) &&
    [...current.stopHosts].every((host) => confirmed.stopHosts.has(host))
    ? 'unchanged'
    : 'added'
}

export function openSleepTwinConfirmation(confirmed: ConfirmedSleep): void {
  useAppStore.getState().openModal('confirm-sleep-twin', {
    hostIds: confirmed.alsoSleptHostIds,
    onConfirm: () => void sleepConfirmedWorktrees(confirmed)
  })
}

/** Sleeps exactly what was confirmed. The check and the send share one tick, so nothing slips between. */
export async function sleepConfirmedWorktrees(confirmed: ConfirmedSleep): Promise<void> {
  const state = useAppStore.getState()
  const changes = confirmed.copiesByWorktree.map((copies) =>
    compareCopies(copies, captureCopies(state, copies.worktreeId))
  )
  if (changes.every((change) => change === 'unchanged')) {
    await runSleepWorktrees(confirmed.copiesByWorktree.map(({ worktreeId }) => worktreeId))
    return
  }
  const current = captureConfirmedSleep(state, confirmed.worktrees)
  if (
    changes.includes('replaced') ||
    current.alsoSleptHostIds.length === 0 ||
    state.activeModal !== 'none'
  ) {
    showWorkspaceListChangedToast()
    return
  }
  openSleepTwinConfirmation(current)
}
