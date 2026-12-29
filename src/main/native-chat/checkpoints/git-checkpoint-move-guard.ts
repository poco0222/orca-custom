import type { BigIntStats } from 'node:fs'
import path from 'node:path'
import { lstat } from 'node:fs/promises'
import {
  assertParentContainedInRoot,
  snapshotDirectoryTree,
  snapshotPolicyFilesForPath
} from './git-checkpoint-file-identity'
import {
  type CleanDirectoryHistory,
  isHostPathContainedIn
} from './git-checkpoint-path-containment'

export type CleanPolicy = {
  hostRoot: string
  cwdPrefix: string
  gitInfoExcludePath?: string | null
  extraPolicyFiles?: readonly string[]
}

export type ApprovedDirectorySnapshot = {
  rootIdentity: string
  treeSnapshot: string
  policySnapshot: string
  gitInfoExcludePath?: string | null
  extraPolicyFiles?: readonly string[]
}

export async function prepareMoveGuard(
  location: { hostBaseDir: string; hostPath: string; relPath: string },
  info: BigIntStats,
  clean: CleanDirectoryHistory,
  {
    approvedDir,
    cleanPolicy
  }: { approvedDir?: ApprovedDirectorySnapshot; cleanPolicy?: CleanPolicy }
) {
  const { hostBaseDir, hostPath, relPath } = location
  if (
    approvedDir &&
    (!info.isDirectory() || `${info.dev}:${info.ino}` !== approvedDir.rootIdentity)
  ) {
    throw new Error(`Refused to move replaced directory during restore: ${relPath}`)
  }
  if (!approvedDir && !info.isDirectory() && !clean.unchanged(hostPath, info)) {
    throw new Error(`Untracked file was modified after rewind started: ${relPath}`)
  }
  await assertParentContainedInRoot(hostBaseDir, hostPath)
  // Policies inside the moved tree travel with it and are covered by its digest.
  const extraPolicyFiles = approvedDir
    ? approvedDir.extraPolicyFiles
    : cleanPolicy?.extraPolicyFiles?.filter((file) => !isHostPathContainedIn(hostPath, file))
  const readPolicy = () =>
    snapshotPolicyFilesForPath(
      cleanPolicy?.hostRoot ?? hostBaseDir,
      (cleanPolicy?.cwdPrefix ?? '') + relPath,
      (approvedDir ?? cleanPolicy)?.gitInfoExcludePath,
      extraPolicyFiles
    )
  let treeSnapshot = approvedDir?.treeSnapshot
  let policySnapshot = approvedDir?.policySnapshot
  if (!approvedDir && info.isDirectory()) {
    policySnapshot = await readPolicy()
    const tree = await snapshotDirectoryTree(hostPath, clean)
    if (!tree || tree.hasBareGitRepo) {
      throw new Error(`Refused to clean unverified or modified directory: ${relPath}`)
    }
    treeSnapshot = tree.digest
    await assertParentContainedInRoot(hostBaseDir, hostPath)
  }
  const parent = path.dirname(hostPath)
  const recordParent =
    !approvedDir && parent !== hostBaseDir ? await clean.trackParent(parent) : undefined
  return {
    treeSnapshot,
    async verify(backupPath: string) {
      await recordParent?.()
      if (treeSnapshot !== undefined) {
        const [movedSnapshot, currentPolicy] = await Promise.all([
          snapshotDirectoryTree(backupPath),
          readPolicy()
        ])
        if (
          currentPolicy !== policySnapshot ||
          !movedSnapshot ||
          movedSnapshot.hasBareGitRepo ||
          movedSnapshot.digest !== treeSnapshot
        ) {
          throw new Error(`Refused to replace concurrently modified directory: ${relPath}`)
        }
      } else {
        const moved = await lstat(backupPath, { bigint: true })
        if (
          moved.dev !== info.dev ||
          moved.ino !== info.ino ||
          moved.mode !== info.mode ||
          moved.size !== info.size ||
          moved.mtimeNs !== info.mtimeNs
        ) {
          throw new Error(`Untracked file changed during rewind: ${relPath}`)
        }
      }
    }
  }
}
