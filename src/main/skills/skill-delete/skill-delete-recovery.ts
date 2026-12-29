import { isDeepStrictEqual } from 'node:util'
import { rollbackSkillDeleteMoves } from './skill-delete-staging'
import { rm } from 'node:fs/promises'
import { join, posix as pathPosix, win32 as pathWin32 } from 'node:path'
import { readNodeFileWithinLimit } from '../../../shared/file-content/node-bounded-file-reader'
import {
  SKILL_DELETE_PLACEMENT_KINDS,
  type SkillDeletePlacementKind
} from '../../../shared/skills/deletion/skill-delete-contract'
import {
  nativeSkillPathSemantics,
  skillPathInside
} from '../../../shared/skills/paths/skill-path-containment'
import {
  nativeSkillInstallFilesystem,
  type SkillInstallFilesystem
} from '../filesystem/skill-install-filesystem'
import {
  isReceipt,
  readSkillInstallReceiptStrict,
  type SkillInstallReceiptV1,
  removeSkillInstallReceipt,
  skillInstallStateKey,
  writeSkillStateFile
} from '../transaction-state/skill-install-provenance'
import { isSkillDeleteStagedName } from './skill-delete-staging-names'

const JOURNAL_MAX_BYTES = 4 * 1024 * 1024

export type SkillDeleteJournalMove = {
  sourcePath: string
  stagedPath: string
  kind: SkillDeletePlacementKind
}

/** Persist guest roots for startup. Older journals have no receipt snapshot. */
export type SkillDeleteJournalV1 = {
  schemaVersion: 1
  operation: 'delete'
  phase: 'prepared' | 'staging' | 'staged'
  /** Literal canonical-placement directory; lock and journal filename use this spelling. */
  canonicalPath: string
  /** Startup rebuilds the guest filesystem from this distro; journal paths already use its accepted spelling. */
  wslDistro: string | null
  allowedRoots: string[]
  receipt?: SkillInstallReceiptV1 | null
  movedCount: number
  moves: SkillDeleteJournalMove[]
}

export function skillDeleteJournalPath(stateDirectory: string, canonicalPath: string): string {
  return join(stateDirectory, 'delete-journals', `${skillInstallStateKey(canonicalPath)}.json`)
}

function validMove(move: unknown, journal: SkillDeleteJournalV1): move is SkillDeleteJournalMove {
  if (typeof move !== 'object' || move === null) {
    return false
  }
  const candidate: Partial<SkillDeleteJournalMove> = move
  if (
    typeof candidate.sourcePath !== 'string' ||
    typeof candidate.stagedPath !== 'string' ||
    !SKILL_DELETE_PLACEMENT_KINDS.includes(candidate.kind as SkillDeletePlacementKind)
  ) {
    return false
  }
  const semantics = nativeSkillPathSemantics()
  const api = semantics.sep === '\\' ? pathWin32 : pathPosix
  return (
    api.dirname(candidate.sourcePath) === api.dirname(candidate.stagedPath) &&
    isSkillDeleteStagedName(
      api.basename(candidate.sourcePath),
      api.basename(candidate.stagedPath)
    ) &&
    journal.allowedRoots.some((root) => skillPathInside(root, candidate.sourcePath!, semantics))
  )
}

function isDeleteJournal(value: unknown, canonicalPath: string): value is SkillDeleteJournalV1 {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const journal: Partial<SkillDeleteJournalV1> = value
  if (
    journal.schemaVersion !== 1 ||
    journal.operation !== 'delete' ||
    journal.canonicalPath !== canonicalPath ||
    (journal.phase !== 'prepared' && journal.phase !== 'staging' && journal.phase !== 'staged') ||
    (typeof journal.wslDistro !== 'string' && journal.wslDistro !== null) ||
    !Array.isArray(journal.allowedRoots) ||
    !journal.allowedRoots.every((root) => typeof root === 'string') ||
    !Array.isArray(journal.moves) ||
    (journal.receipt != null &&
      (!isReceipt(journal.receipt) || journal.receipt.canonicalPath !== canonicalPath)) ||
    (journal.phase === 'prepared' && journal.movedCount !== 0) ||
    (journal.phase === 'staged' && journal.movedCount !== journal.moves.length) ||
    !Number.isInteger(journal.movedCount)
  ) {
    return false
  }
  const candidate = journal as SkillDeleteJournalV1
  if (candidate.movedCount < 0 || candidate.movedCount > candidate.moves.length) {
    return false
  }
  const sources = new Set(candidate.moves.map((move: SkillDeleteJournalMove) => move?.sourcePath))
  return (
    sources.size === candidate.moves.length &&
    candidate.moves.every((move) => validMove(move, candidate))
  )
}

export async function writeSkillDeleteJournal(
  stateDirectory: string,
  journal: SkillDeleteJournalV1
): Promise<void> {
  await writeSkillStateFile(skillDeleteJournalPath(stateDirectory, journal.canonicalPath), journal)
}

export async function readSkillDeleteRecoveryJournal(
  stateDirectory: string,
  canonicalPath: string
): Promise<SkillDeleteJournalV1 | null> {
  try {
    const parsed: unknown = JSON.parse(
      (
        await readNodeFileWithinLimit(
          skillDeleteJournalPath(stateDirectory, canonicalPath),
          JOURNAL_MAX_BYTES
        )
      ).buffer.toString('utf8')
    )
    if (!isDeleteJournal(parsed, canonicalPath)) {
      throw new Error('skill-delete-journal-invalid')
    }
    return parsed
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null
    }
    throw error
  }
}

export async function recoverSkillDeleteTransaction(
  stateDirectory: string,
  canonicalPath: string,
  filesystem: SkillInstallFilesystem = nativeSkillInstallFilesystem
): Promise<void> {
  const journal = await readSkillDeleteRecoveryJournal(stateDirectory, canonicalPath)
  if (!journal) {
    return
  }
  const conflict = new Error('skill-delete-recovery-conflict')
  if (journal.wslDistro && filesystem === nativeSkillInstallFilesystem) {
    throw conflict
  }
  const staged = journal.moves.slice(0, journal.movedCount)
  const current = await readSkillInstallReceiptStrict(stateDirectory, canonicalPath)
  if (current && !isDeepStrictEqual(journal.receipt, current)) {
    throw conflict
  }
  if (journal.phase === 'staged') {
    const sources = await filesystem.inspectPaths?.(staged.map((move) => move.sourcePath))
    if (staged.some((move) => sources?.get(move.sourcePath)?.kind !== 'missing')) {
      throw conflict
    }
    for (const move of staged) {
      await filesystem.remove(move.stagedPath)
    }
    if (current) {
      if (
        !isDeepStrictEqual(
          current,
          await readSkillInstallReceiptStrict(stateDirectory, canonicalPath)
        )
      ) {
        throw conflict
      }
      await removeSkillInstallReceipt(stateDirectory, canonicalPath)
    }
  } else if ((await rollbackSkillDeleteMoves(staged, filesystem)).length) {
    throw conflict
  }
  await rm(skillDeleteJournalPath(stateDirectory, canonicalPath), { force: true })
}
