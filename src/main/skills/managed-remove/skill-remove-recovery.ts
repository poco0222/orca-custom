import { isDeepStrictEqual } from 'node:util'
import { lstat, readlink, rm } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import {
  nativeSkillPathSemantics,
  normalizedSkillPath,
  skillPathInside
} from '../../../shared/skills/paths/skill-path-containment'
import { readNodeFileWithinLimit } from '../../../shared/file-content/node-bounded-file-reader'
import type { SkillPlacementResult } from '../../../shared/skills/installation/skill-install-contract'
import type { SkillInstallFilesystem } from '../filesystem/skill-install-filesystem'
import { nativeSkillInstallFilesystem } from '../filesystem/skill-install-filesystem'
import {
  isReceipt,
  readSkillInstallReceiptStrict,
  skillInstallStateKey,
  writeSkillInstallReceipt,
  type SkillInstallReceiptV1
} from '../transaction-state/skill-install-provenance'

export type RemovalMove = {
  sourcePath: string
  backupPath: string
  placement: SkillPlacementResult
  expectedDigest?: string
  expectedAliasTarget?: string
}

export type SkillRemovalJournalV1 = {
  schemaVersion: 1
  operation: 'remove'
  phase: 'prepared' | 'moving' | 'receipt-removed'
  canonicalPath: string
  movedCount: number
  moves: RemovalMove[]
  receipt: SkillInstallReceiptV1
  allowedProviderRoots: string[]
}

const SKILL_TRANSACTION_JOURNAL_MAX_BYTES = 4 * 1024 * 1024

export function skillRemovalJournalPath(stateDirectory: string, canonicalPath: string): string {
  return join(stateDirectory, 'removal-journals', `${skillInstallStateKey(canonicalPath)}.json`)
}

function validBackup(move: RemovalMove): boolean {
  return (
    typeof move?.sourcePath === 'string' &&
    typeof move.backupPath === 'string' &&
    Boolean(move.placement) &&
    typeof move.placement.path === 'string' &&
    typeof move.placement.topology === 'string' &&
    dirname(move.sourcePath) === dirname(move.backupPath) &&
    basename(move.backupPath).startsWith(`.${basename(move.sourcePath)}.orca-remove-backup-`)
  )
}

// Native-only call site: a journal's paths are always the process's own.
function normalizedPath(path: string): string {
  return normalizedSkillPath(path, nativeSkillPathSemantics())
}

function pathInside(root: string, path: string): boolean {
  return skillPathInside(root, path, nativeSkillPathSemantics())
}

function moveOwnedByJournal(journal: Partial<SkillRemovalJournalV1>, move: RemovalMove): boolean {
  if (!journal.receipt || !Array.isArray(journal.allowedProviderRoots)) {
    return false
  }
  const canonical = normalizedPath(journal.canonicalPath!)
  const source = normalizedPath(move.sourcePath)
  if (source === canonical) {
    return (
      move.placement.topology === 'canonical-copy' &&
      typeof move.expectedDigest === 'string' &&
      /^[a-f0-9]{64}$/.test(move.expectedDigest)
    )
  }
  const receiptPlacement = journal.receipt.placements.find(
    (placement) => normalizedPath(placement.path) === source
  )
  return Boolean(
    receiptPlacement &&
    receiptPlacement.topology === move.placement.topology &&
    journal.allowedProviderRoots.some(
      (root) =>
        pathInside(root, move.sourcePath) &&
        normalizedPath(move.sourcePath) ===
          normalizedPath(join(root, basename(journal.canonicalPath!)))
    ) &&
    (move.placement.topology === 'provider-alias'
      ? move.expectedAliasTarget === journal.canonicalPath
      : move.expectedDigest === journal.receipt.packageDigest)
  )
}

function isRemovalJournal(value: unknown, canonicalPath: string): value is SkillRemovalJournalV1 {
  if (!value || typeof value !== 'object') {
    return false
  }
  const journal = value as Partial<SkillRemovalJournalV1>
  return (
    journal.schemaVersion === 1 &&
    journal.operation === 'remove' &&
    journal.canonicalPath === canonicalPath &&
    (journal.phase === 'prepared' ||
      journal.phase === 'moving' ||
      journal.phase === 'receipt-removed') &&
    Number.isInteger(journal.movedCount) &&
    Array.isArray(journal.moves) &&
    isReceipt(journal.receipt) &&
    journal.receipt.canonicalPath === canonicalPath &&
    Array.isArray(journal.allowedProviderRoots) &&
    journal.moves.every((move) => validBackup(move) && moveOwnedByJournal(journal, move)) &&
    new Set(journal.moves.map((move) => normalizedPath(move.sourcePath))).size ===
      journal.moves.length &&
    journal.movedCount! >= 0 &&
    journal.movedCount! <= journal.moves.length &&
    (journal.phase !== 'prepared' || journal.movedCount === 0) &&
    (journal.phase !== 'receipt-removed' || journal.movedCount === journal.moves.length)
  )
}

async function removalPathMatches(
  path: string,
  move: RemovalMove,
  receipt: SkillInstallReceiptV1,
  filesystem: SkillInstallFilesystem
): Promise<boolean> {
  if (move.expectedAliasTarget) {
    if (filesystem.aliasTargets) {
      return filesystem.aliasTargets(move.expectedAliasTarget, path)
    }
    const target = await readlink(path).catch(() => null)
    return Boolean(
      target &&
      normalizedPath(resolve(dirname(path), target)) === normalizedPath(move.expectedAliasTarget)
    )
  }
  if (!move.expectedDigest) {
    return false
  }
  const observed = await filesystem.observeSkill(path, receipt.fileModes).catch(() => null)
  return observed?.observedDigest === move.expectedDigest
}

export async function readSkillRemovalRecoveryJournal(
  stateDirectory: string,
  canonicalPath: string
): Promise<SkillRemovalJournalV1 | null> {
  try {
    const value: unknown = JSON.parse(
      (
        await readNodeFileWithinLimit(
          skillRemovalJournalPath(stateDirectory, canonicalPath),
          SKILL_TRANSACTION_JOURNAL_MAX_BYTES
        )
      ).buffer.toString('utf8')
    )
    if (!isRemovalJournal(value, canonicalPath)) {
      throw new Error('skill-removal-journal-invalid')
    }
    return value
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null
    }
    throw error
  }
}

export async function skillRemovalPathExists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return false
    }
    throw error
  }
}

export async function recoverSkillRemovalTransaction(
  stateDirectory: string,
  canonicalPath: string,
  filesystem: SkillInstallFilesystem = nativeSkillInstallFilesystem
): Promise<void> {
  const journal = await readSkillRemovalRecoveryJournal(stateDirectory, canonicalPath)
  if (!journal) {
    return
  }
  const { receipt, moves, movedCount, phase } = journal
  const conflict = new Error('skill-removal-recovery-conflict')
  const current = await readSkillInstallReceiptStrict(stateDirectory, canonicalPath)
  if (current && (phase === 'receipt-removed' || !isDeepStrictEqual(current, receipt))) {
    throw conflict
  }
  if (receipt.wslDistro && filesystem === nativeSkillInstallFilesystem) {
    throw conflict
  }
  if (
    !current &&
    phase !== 'receipt-removed' &&
    (phase === 'prepared' || movedCount !== moves.length)
  ) {
    throw conflict
  }
  const paths = await filesystem.inspectPaths?.([
    canonicalPath,
    ...moves.flatMap((move) => [move.sourcePath, move.backupPath])
  ])
  function missing(path: string): boolean {
    const inspection = paths?.get(path)
    if (!inspection) {
      throw conflict
    }
    return inspection.kind === 'missing'
  }
  if (!moves.some((move) => move.sourcePath === canonicalPath) && !missing(canonicalPath)) {
    throw conflict
  }
  const pending: RemovalMove[] = []
  for (const [index, move] of moves.entries()) {
    const sourceMissing = missing(move.sourcePath)
    const backupMissing = missing(move.backupPath)
    if (phase === 'receipt-removed') {
      if (!sourceMissing) {
        throw conflict
      }
      if (backupMissing) {
        continue
      }
    } else if (sourceMissing === backupMissing || (index >= movedCount && sourceMissing)) {
      throw conflict
    }
    const path = backupMissing ? move.sourcePath : move.backupPath
    if (paths?.get(path)?.kind !== (move.expectedAliasTarget ? 'symlink' : 'directory')) {
      throw conflict
    }
    if (!(await removalPathMatches(path, move, receipt, filesystem))) {
      throw conflict
    }
    if (!backupMissing) {
      pending.push(move)
    }
  }
  if (phase === 'receipt-removed') {
    for (const move of pending) {
      await filesystem.remove(move.backupPath)
    }
  } else {
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      const move = pending[index]
      const destination = await filesystem.inspectPaths?.([move.sourcePath])
      if (destination?.get(move.sourcePath)?.kind !== 'missing') {
        throw conflict
      }
      await filesystem.rename(move.backupPath, move.sourcePath)
    }
    if (!current) {
      // A sync client may have replaced a restored path before the receipt is republished.
      for (const move of moves) {
        if (!(await removalPathMatches(move.sourcePath, move, receipt, filesystem))) {
          throw conflict
        }
      }
      if (
        !moves.some((move) => move.sourcePath === canonicalPath) &&
        (await filesystem.inspectPaths?.([canonicalPath]))?.get(canonicalPath)?.kind !== 'missing'
      ) {
        throw conflict
      }
      if (await readSkillInstallReceiptStrict(stateDirectory, canonicalPath)) {
        throw conflict
      }
      await writeSkillInstallReceipt(stateDirectory, receipt)
    }
  }
  await rm(skillRemovalJournalPath(stateDirectory, canonicalPath), { force: true })
}
