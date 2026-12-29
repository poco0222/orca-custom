import type { AppState } from '@/store/types'
import { findIndexedDetectedWorktrees } from '@/lib/workspace/ownership/worktree-runtime-owner-index'
import { getIndexedWorktreesById } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import { worktreeCopyOwnerKey } from '@/store/slices/worktrees/metadata/worktree-copy-review-clear'
import {
  selectDetectedWorktreesByRepo,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { findSoleHostCopy } from '../../../../../shared/worktree/host-qualified-identity'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { Worktree } from '../../../../../shared/worktree/types'

/** The checkout a prompt named. An id is `repoId::path`, so a recreated checkout reuses it. */
export type ConfirmedWorktree = Pick<
  Worktree,
  'id' | 'hostId' | 'instanceId' | 'runtimeOwnerEnvironmentId' | 'branch' | 'createdAt'
>

type CatalogState = Pick<AppState, 'worktreesByRepo' | 'detectedWorktreesByRepo'>

export type ConfirmedWorktreeMatch =
  | { kind: 'same' | 'replaced' | 'missing' }
  /** An unstamped side: the ids agree but nothing shows it is the same checkout. */
  | { kind: 'unproven'; current: ConfirmedWorktree }

export function pinWorktree(row: ConfirmedWorktree): ConfirmedWorktree {
  const { id, hostId, instanceId, runtimeOwnerEnvironmentId, branch, createdAt } = row
  return { id, hostId, instanceId, runtimeOwnerEnvironmentId, branch, createdAt }
}

/** Every listed copy of an id; hidden copies count, because a recreated checkout may be hidden. */
export function listWorktreeCopies(state: CatalogState, worktreeId: string): ConfirmedWorktree[] {
  const known = getIndexedWorktreesById(selectWorktreesByRepo(state), worktreeId)
  const knownOwners = new Set(known.map(worktreeCopyOwnerKey))
  const hidden = findIndexedDetectedWorktrees(
    selectDetectedWorktreesByRepo(state),
    worktreeId
  ).filter((row) => !knownOwners.has(worktreeCopyOwnerKey(row)))
  return [...known, ...hidden]
}

/** Hidden rows answer only when no visible row does, since their listing may be older. */
function copiesOnHost(
  state: CatalogState,
  worktreeId: string,
  hostId: ExecutionHostId | undefined
): readonly ConfirmedWorktree[] {
  const onHost = (rows: readonly ConfirmedWorktree[]): readonly ConfirmedWorktree[] =>
    hostId ? rows.filter((row) => row.hostId === hostId) : rows
  const visible = onHost(getIndexedWorktreesById(selectWorktreesByRepo(state), worktreeId))
  return visible.length > 0
    ? visible
    : onHost(findIndexedDetectedWorktrees(selectDetectedWorktreesByRepo(state), worktreeId))
}

export function findWorktreeCopy(
  state: CatalogState,
  worktreeId: string,
  hostId: ExecutionHostId | undefined
): ConfirmedWorktree | undefined {
  return findSoleHostCopy(copiesOnHost(state, worktreeId, hostId), worktreeCopyOwnerKey)
}

export function matchConfirmedWorktree(
  state: CatalogState,
  confirmed: ConfirmedWorktree
): ConfirmedWorktreeMatch {
  const rows = copiesOnHost(state, confirmed.id, confirmed.hostId)
  if (rows.length === 0) {
    return { kind: 'missing' }
  }
  const current = findSoleHostCopy(rows, worktreeCopyOwnerKey)
  if (!current) {
    return { kind: 'replaced' }
  }
  if (current.instanceId && confirmed.instanceId) {
    return { kind: current.instanceId === confirmed.instanceId ? 'same' : 'replaced' }
  }
  return worktreeCopyOwnerKey(current) === worktreeCopyOwnerKey(confirmed)
    ? { kind: 'unproven', current }
    : { kind: 'replaced' }
}

/** For the moment between a click and its send. A longer-lived prompt must not trust unstamped rows. */
export function isSameCheckout(left: ConfirmedWorktree, right: ConfirmedWorktree): boolean {
  if (left.instanceId || right.instanceId) {
    return left.instanceId === right.instanceId
  }
  return (
    worktreeCopyOwnerKey(left) === worktreeCopyOwnerKey(right) &&
    left.branch === right.branch &&
    left.createdAt === right.createdAt
  )
}

export function isStillConfirmed(state: CatalogState, confirmed: ConfirmedWorktree): boolean {
  const match = matchConfirmedWorktree(state, confirmed)
  return (
    match.kind === 'same' || (match.kind === 'unproven' && isSameCheckout(match.current, confirmed))
  )
}
