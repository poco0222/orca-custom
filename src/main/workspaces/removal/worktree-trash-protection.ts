import { dirname, join } from 'node:path'
import { lstat, realpath } from '../../filesystem/asar-transparent-fs'
import { toHostRemovalPath } from '../../filesystem/host-tree-removal'
import { getErrorCode } from '../../git/worktrees/worktree-operation-options'
import { splitWorktreeIdForFilesystem } from '../../../shared/worktree/id'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import { isRepoOnCatalogHost } from '../../../shared/execution-host/execution-host'
import { parseWslPath } from '../../wsl/filesystem/unc-path-access'
import { worktreeRemovalBlocked } from './worktree-removal-readiness'
import { getPathOps } from './worktree-removal-home-guard'
import {
  foldCanonicalPath,
  normalizeSweepPath,
  type WorktreeTrashSweepRoot,
  type VerifiedDirectoryStep
} from './worktree-trash-directory-chain'

// Only names produced by the retired rename scheme qualify for legacy cleanup.
export const TRASH_ENTRY_PATTERN = /^wt-\d+-[0-9a-f]{8}$/

type SweepCatalog = NonNullable<WorktreeTrashSweepRoot['catalog']>

function protectionKey(path: string): string {
  return foldCanonicalPath(normalizeSweepPath(path))
}

// Only pay for Git enumeration if a legacy trash directory actually exists.
export async function collectProtectedPaths(
  catalogs: Set<SweepCatalog>,
  signal?: AbortSignal
): Promise<Set<string>> {
  const paths = new Set<string>()
  const { listWorktreesStrict } = await import('../../git/worktrees/catalog/worktree-listing')
  for (const catalog of catalogs) {
    for (const id of catalog.localWorktreeIds?.() ?? []) {
      const parsed = splitWorktreeIdForFilesystem(id)
      if (parsed && !parseWslPath(parsed.worktreePath)) {
        paths.add(parsed.worktreePath)
      }
    }
    for (const repo of catalog.repos) {
      if (!isRepoOnCatalogHost(repo) || parseWslPath(repo.path)) {
        continue
      }
      paths.add(repo.path)
      if (isFolderRepo(repo)) {
        continue
      }
      const worktrees = await listWorktreesStrict(repo.path, {
        signal,
        includeCreatePreparations: true
      })
      for (const worktree of worktrees) {
        if (!parseWslPath(worktree.path)) {
          paths.add(worktree.path)
        }
      }
    }
  }
  const keys = new Set<string>()
  const protect = (path: string): void => {
    const key = protectionKey(path)
    keys.add(key)
    // A recursive delete must not swallow a workspace nested inside a retired trash entry.
    for (let parent = dirname(key); parent !== dirname(parent); parent = dirname(parent)) {
      if (TRASH_ENTRY_PATTERN.test(getPathOps(parent).basename(parent))) {
        keys.add(parent)
      }
    }
  }
  for (const path of paths) {
    if (signal?.aborted) {
      break
    }
    protect(path)
    try {
      protect(await realpath(toHostRemovalPath(path)))
    } catch (error) {
      if (getErrorCode(error) !== 'ENOENT') {
        throw error
      }
    }
  }
  return keys
}

export async function safeContainer(
  chain: readonly VerifiedDirectoryStep[],
  protectedRoots: Set<string>,
  includesEntry = false
): Promise<boolean> {
  for (const step of chain) {
    if (
      protectedRoots.has(protectionKey(step.path)) ||
      (step.canonicalPath && protectedRoots.has(protectionKey(step.canonicalPath)))
    ) {
      return false
    }
    // The retired checkout itself may still carry its old .git file.
    if (includesEntry && step === chain.at(-1)) {
      continue
    }
    try {
      await lstat(toHostRemovalPath(join(step.path, '.git')))
      return false
    } catch (error) {
      if (getErrorCode(error) !== 'ENOENT') {
        return false
      }
    }
  }
  return !worktreeRemovalBlocked()
}
