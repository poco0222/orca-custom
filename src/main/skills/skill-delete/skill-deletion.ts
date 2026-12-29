import { isDeepStrictEqual } from 'node:util'
import { guardSkillJournals } from '../transaction-state/skill-journal-guard'
import { rm } from 'node:fs/promises'
import { posix as pathPosix, win32 as pathWin32 } from 'node:path'
import type { Repo } from '../../../shared/repository/repo-types'
import type {
  SkillDeletePlan,
  SkillDeletePlanEntry,
  SkillDeleteRequest,
  SkillDeleteResult,
  SkillDeleteResultEntry
} from '../../../shared/skills/deletion/skill-delete-contract'
import { nativeSkillPathSemantics } from '../../../shared/skills/paths/skill-path-containment'
import { buildSkillDeletePlan, type ResolvedSkillDeletePlan } from './skill-delete-plan'
import {
  recoverSkillDeleteTransaction,
  skillDeleteJournalPath,
  writeSkillDeleteJournal,
  readSkillDeleteRecoveryJournal,
  type SkillDeleteJournalV1
} from './skill-delete-recovery'
import {
  planSkillDeleteMoves,
  removeStagedSkillDeleteMoves,
  stageSkillDeleteMoves
} from './skill-delete-staging'
import {
  clearSkillDiscoveryCaches,
  type ResolvedSkillDiscoveryTarget
} from '../discovery/skill-discovery-target'
import {
  acquireSkillInstallLock,
  skillInstallLockPath
} from '../transaction-state/skill-install-lock'
import {
  readSkillInstallReceiptStrict,
  removeSkillInstallReceipt
} from '../transaction-state/skill-install-provenance'
import type { SkillInstallFilesystem } from '../filesystem/skill-install-filesystem'
import type { SkillProviderRootOverrides } from '../providers/skill-provider-destinations'
import { recordSkillDeleteOperation } from '../observability/skill-operation-observability'

export type SkillDeleteServiceInput = {
  request: SkillDeleteRequest
  target: ResolvedSkillDiscoveryTarget
  repos: readonly Repo[]
  providerRootOverrides?: SkillProviderRootOverrides
  filesystem: SkillInstallFilesystem
  /** `<userData>/skill-installs` — the same state root install and remove use. */
  stateDirectory: string
  wslDistro?: string | null
  homeDir?: string
  /** Shared lock default is 5s. */
  lockTimeoutMs?: number
}

export async function previewSkillDeletion(
  input: SkillDeleteServiceInput
): Promise<SkillDeletePlan> {
  return (await buildSkillDeletePlan(input)).plan
}

/** Recompute host-owned plans; isolate each skill with its lock/journal so a failure cannot stop the batch. */
export async function deleteSkills(input: SkillDeleteServiceInput): Promise<SkillDeleteResult> {
  const resolved = await buildSkillDeletePlan(input)
  const skills: SkillDeleteResultEntry[] = []
  for (const [index, entry] of resolved.plan.skills.entries()) {
    skills.push(
      entry.blocked
        ? {
            id: entry.id,
            name: entry.name,
            status: 'skipped',
            blocked: entry.blocked,
            removedPaths: []
          }
        : await deleteOneSkill(entry, resolved, input, index)
    )
  }
  // Clear coalesced, per-root and retained pre-delete answers or the removed skill row reappears.
  clearSkillDiscoveryCaches()
  recordSkillDeleteOperation({
    operationId: resolved.plan.operationId,
    hostKind: input.target.kind,
    skills,
    // Log hashed root ids only; labels and paths expose private names.
    rootIds: [
      ...new Set(
        [...resolved.placementRoots.values()].flatMap((placements) =>
          placements.map((placement) => placement.root.id)
        )
      )
    ]
  })
  return { operationId: resolved.plan.operationId, skills }
}

function deletionLockKey(entry: SkillDeletePlanEntry, resolved: ResolvedSkillDeletePlan): string {
  const api = nativeSkillPathSemantics().sep === '\\' ? pathWin32 : pathPosix
  const canonical = entry.placements.find((placement) => placement.kind === 'canonical')
  // Install locks literal placement paths, so realpath keys would not contend under symlinked homes. Without canonical placement, prefer an owned alias over external content.
  return resolved.toFilesystemPath(
    canonical?.path ?? entry.placements[0]?.path ?? api.dirname(entry.canonicalPath)
  )
}

async function deleteOneSkill(
  entry: SkillDeletePlanEntry,
  resolved: ResolvedSkillDeletePlan,
  input: SkillDeleteServiceInput,
  index: number
): Promise<SkillDeleteResultEntry> {
  const lockKeyPath = deletionLockKey(entry, resolved)
  let releaseLock: (() => Promise<void>) | undefined
  try {
    releaseLock = await acquireSkillInstallLock({
      path: skillInstallLockPath(input.stateDirectory, lockKeyPath),
      ...(input.lockTimeoutMs === undefined ? {} : { timeoutMs: input.lockTimeoutMs })
    })
  } catch {
    return { id: entry.id, name: entry.name, status: 'busy', removedPaths: [] }
  }
  try {
    await guardSkillJournals(input.stateDirectory, lockKeyPath, 'delete')
    await recoverSkillDeleteTransaction(input.stateDirectory, lockKeyPath, input.filesystem)
    if (await readSkillDeleteRecoveryJournal(input.stateDirectory, lockKeyPath)) {
      throw new Error('skill-delete-recovery-conflict')
    }
    const fresh = await buildSkillDeletePlan({
      ...input,
      request: { ...input.request, skills: [input.request.skills[index]] }
    })
    const latest = fresh.plan.skills[0]
    if (
      latest.blocked ||
      fresh.observedTimes[0] !== resolved.observedTimes[index] ||
      latest.canonicalPath !== entry.canonicalPath ||
      deletionLockKey(latest, fresh) !== lockKeyPath ||
      !isDeepStrictEqual(latest.placements, entry.placements)
    ) {
      return {
        id: entry.id,
        name: entry.name,
        status: 'skipped',
        blocked: latest.blocked ?? 'stale',
        removedPaths: []
      }
    }
    try {
      return await runStagedDeletion(latest, fresh, input, lockKeyPath)
    } catch (error) {
      await recoverSkillDeleteTransaction(input.stateDirectory, lockKeyPath, input.filesystem)
      throw error
    }
  } catch {
    return { id: entry.id, name: entry.name, status: 'failed', removedPaths: [] }
  } finally {
    await releaseLock()
  }
}

async function runStagedDeletion(
  entry: SkillDeletePlanEntry,
  resolved: ResolvedSkillDeletePlan,
  input: SkillDeleteServiceInput,
  lockKeyPath: string
): Promise<SkillDeleteResultEntry> {
  const receipt = await readSkillInstallReceiptStrict(input.stateDirectory, lockKeyPath)
  const moves = planSkillDeleteMoves(entry.placements, resolved.toFilesystemPath)
  const journal = (
    phase: SkillDeleteJournalV1['phase'],
    movedCount: number
  ): SkillDeleteJournalV1 => ({
    schemaVersion: 1,
    operation: 'delete',
    phase,
    canonicalPath: lockKeyPath,
    wslDistro: input.wslDistro ?? null,
    allowedRoots: resolved.rootPaths.map(resolved.toFilesystemPath),
    receipt,
    movedCount,
    moves
  })
  // Persist intent before rename so a crash cannot orphan staged directories.
  await writeSkillDeleteJournal(input.stateDirectory, journal('prepared', 0))

  const staging = await stageSkillDeleteMoves({
    moves,
    filesystem: input.filesystem,
    onProgress: (movedCount) =>
      writeSkillDeleteJournal(input.stateDirectory, journal('staging', movedCount))
  })
  if (staging.status !== 'staged') {
    return staging.status === 'partial'
      ? {
          id: entry.id,
          name: entry.name,
          status: 'partial',
          removedPaths: [],
          stagedPaths: staging.stagedPaths
        }
      : await failedStagingResult(input.stateDirectory, lockKeyPath, entry)
  }

  await writeSkillDeleteJournal(input.stateDirectory, journal('staged', moves.length))
  const removal = await removeStagedSkillDeleteMoves(moves, input.filesystem)
  let receiptRemoved = true
  try {
    if (
      !isDeepStrictEqual(
        receipt,
        await readSkillInstallReceiptStrict(input.stateDirectory, lockKeyPath)
      )
    ) {
      throw new Error('skill-delete-recovery-conflict')
    }
    if (receipt) {
      await removeSkillInstallReceipt(input.stateDirectory, lockKeyPath)
    }
  } catch {
    receiptRemoved = false
  }
  if (removal.unremoved.length === 0 && receiptRemoved) {
    await rm(skillDeleteJournalPath(input.stateDirectory, lockKeyPath), { force: true })
  }
  return {
    id: entry.id,
    name: entry.name,
    // Full staging removes discovered content; receipt-cleanup failure keeps its retry journal.
    status: removal.unremoved.length > 0 ? 'partial' : 'deleted',
    removedPaths: removal.removedPaths,
    ...(removal.unremoved.length > 0 ? { stagedPaths: removal.unremoved } : {})
  }
}

async function failedStagingResult(
  stateDirectory: string,
  lockKeyPath: string,
  entry: SkillDeletePlanEntry
): Promise<SkillDeleteResultEntry> {
  await rm(skillDeleteJournalPath(stateDirectory, lockKeyPath), { force: true })
  return { id: entry.id, name: entry.name, status: 'failed', removedPaths: [] }
}
