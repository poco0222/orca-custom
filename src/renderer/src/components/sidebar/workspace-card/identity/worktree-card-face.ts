import { useMemo } from 'react'
import { useAppStoreEntry, useAppStoreKey } from '@/store/use-app-store-keys'
import { faceIndex, faceIndexes, type FaceEntry } from '@/components/sidebar/faces/face-index'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { FolderWorkspace } from '../../../../../../shared/folder-workspaces/folder-workspace-types'
import { projectGroupIdFromRepoId } from '../../../../../../shared/folder-workspaces/folder-workspace-worktree'
import { folderWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'
import type { LineageChildRef } from '../../../../../../shared/sidebar-list/row-types'
import type { WorktreeStatus } from '../../../../../../shared/worktree/row-display/worktree-status-rollup'
import { getWorktreeExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { WorktreeCardController } from '../controller/use-worktree-card-controller'
import { useWorktreeCardTitleStatus, type TitleStatus } from '../surface/worktree-card-title-status'
import {
  useHostScopedWorktreeActivityStatuses,
  worktreeActivityKey
} from '../activity/use-worktree-activity-statuses'

const NO_ENTRIES: readonly FaceEntry[] = []
const NO_REFS: readonly LineageChildRef[] = []

// Every row of a project reads the same store array, so the catalog is built once per array, not per row.
const gitEntriesCache = new WeakMap<readonly Worktree[], readonly FaceEntry[]>()
const folderEntriesCache = new WeakMap<
  readonly FolderWorkspace[],
  Map<string, readonly FaceEntry[]>
>()

export function gitWorkspaceFaceEntries(
  worktrees: readonly Worktree[] | undefined
): readonly FaceEntry[] {
  if (!worktrees || worktrees.length === 0) {
    return NO_ENTRIES
  }
  let entries = gitEntriesCache.get(worktrees)
  if (!entries) {
    entries = worktrees.map((worktree) => ({ id: worktree.id, time: worktree.createdAt ?? null }))
    gitEntriesCache.set(worktrees, entries)
  }
  return entries
}

export function folderWorkspaceFaceEntries(
  folders: readonly FolderWorkspace[],
  projectGroupId: string
): readonly FaceEntry[] {
  let byGroup = folderEntriesCache.get(folders)
  if (!byGroup) {
    const groups = new Map<string, FaceEntry[]>()
    for (const folder of folders) {
      const entry = { id: folderWorkspaceKey(folder.id), time: folder.createdAt }
      const group = groups.get(folder.projectGroupId)
      if (group) {
        group.push(entry)
      } else {
        groups.set(folder.projectGroupId, [entry])
      }
    }
    byGroup = groups
    folderEntriesCache.set(folders, byGroup)
  }
  return byGroup.get(projectGroupId) ?? NO_ENTRIES
}

/** The card's Doodles face: distinct within its project, probed in creation order across every workspace. */
export function useWorktreeCardFaceIndex(worktree: Worktree): number {
  const projectGroupId = projectGroupIdFromRepoId(worktree.repoId)
  const gitWorktrees = useAppStoreEntry(
    'worktreesByRepo',
    projectGroupId === null ? worktree.repoId : null
  )
  const folderEntries = useAppStoreKey('folderWorkspaces', (folders) =>
    projectGroupId === null ? NO_ENTRIES : folderWorkspaceFaceEntries(folders, projectGroupId)
  )
  const entries = projectGroupId === null ? gitWorkspaceFaceEntries(gitWorktrees) : folderEntries
  return faceIndexes('workspace', entries).get(worktree.id) ?? faceIndex('workspace', worktree.id)
}

const LIVE_SIGNALS = new Set(['needs', 'failed', 'unread', 'working'])
const LIVE_STATUSES = new Set<WorktreeStatus>(['working', 'monitoring', 'permission', 'failed'])

/** True while the title's rolled-up signals report unread, work, monitoring, waiting or failure. */
export function titleStatusIsLive(status: TitleStatus): boolean {
  return Boolean(
    status.unread ||
    status.liveWork ||
    status.ownAttention ||
    status.exceptions.some((exception) => LIVE_SIGNALS.has(exception.kind)) ||
    status.slotAgentSignals.allSignals.some((signal) => LIVE_SIGNALS.has(signal.kind))
  )
}

/**
 * Whether the face may move. Offline, deleting and window-marker cards hold still; so does any card
 * whose state can't be read. v2 with status on rolls its own terminal status into the title; other
 * styles read it here so v1 and classic cards still wake for a working, waiting or failed terminal.
 */
export function useWorktreeCardFaceLive(card: WorktreeCardController): boolean {
  const status = useWorktreeCardTitleStatus()
  const still =
    card.isDeleting ||
    card.isRuntimeDisconnected ||
    card.isSshDisconnected ||
    Boolean(card.windowMarkerOwnerKey || card.windowMarkerLabel) ||
    status?.offline === true
  const readsOwnStatus = !still && !(status?.v2 && status.showStatus)
  const hostId = getWorktreeExecutionHostId(card.worktree, card.repo)
  const refs = useMemo<readonly LineageChildRef[]>(
    () => (readsOwnStatus ? [{ id: card.worktree.id, hostId }] : NO_REFS),
    [card.worktree.id, hostId, readsOwnStatus]
  )
  const ownStatuses = useHostScopedWorktreeActivityStatuses(refs)
  if (still) {
    return false
  }
  const ownStatus = readsOwnStatus ? ownStatuses.get(worktreeActivityKey(refs[0])) : undefined
  if (ownStatus !== undefined && LIVE_STATUSES.has(ownStatus)) {
    return true
  }
  return status ? titleStatusIsLive(status) : card.worktree.isUnread
}
