import { basename } from '@/lib/path'
import { extractIpcErrorMessage } from '@/runtime/errors/ipc-error'
import { describeDropSkipReason } from '@/lib/files/drop/drop-skip-reason-copy'
import { AGENT_SESSION_ATTACHMENT_UPLOAD_FILE_CONCURRENCY } from '../../../../../../shared/agent-session/agent-session-attachment-upload-pipeline'
import { isAgentInlineImagePath } from '../../../../../../shared/native-chat/input/composer/agent-inline-image-types'
import type { NativeChatAttachmentFocusOptions } from '../uploads/native-chat-resolved-path-ownership'
import {
  nativeChatAttachFailedNotice,
  nativeChatAttachmentOwnerChangedNotice,
  nativeChatWorktreeNotReadyNotice
} from './native-chat-attachment-notices'
import {
  prepareNativeChatSessionAttachmentUpload,
  uploadNativeChatSessionAttachmentPaths
} from '../uploads/native-chat-session-attachment-upload'
import {
  resolveNativeChatAgentStagingTarget,
  type NativeChatAttachmentStagingOwner,
  type NativeChatRuntimeSessionAttachmentOwner
} from '../uploads/native-chat-attachment-owner'
import { stageClientFilesForAgent } from '@/runtime/files/imports/agent-file-staging'

export type NativeChatPendingAttachmentOptions = NativeChatAttachmentFocusOptions & {
  insertReferences?: ((paths: string[]) => void) | null
}

export type NativeChatPendingAttachmentChips = {
  /** `serverOwned`: the file will live on the remote target, so a remote terminal may take it. */
  begin: (previewUrl?: string, pendingName?: string, serverOwned?: boolean) => string | null
  resolve: (
    id: string,
    path: string,
    connectionId?: string | null,
    options?: NativeChatPendingAttachmentOptions
  ) => boolean
  /** Whether the chip still waits for its file; false once the user removed it. */
  has: (id: string) => boolean
  /** Removes the chip; false when the user already removed it, so its file must not attach. */
  drop: (id: string) => boolean
  /** Persist @path references in the draft through IME composition and remounts. */
  attachReferences: (
    references: { id: string; path: string }[],
    options?: NativeChatPendingAttachmentOptions
  ) => boolean
}

export type NativeChatReservedAttachment = { path: string; chipId: string }

export type NativeChatAttachmentAdmission = {
  chips: Pick<NativeChatPendingAttachmentChips, 'has'>
  isAbandoned: () => boolean
  ownerStillCurrent: () => boolean
}

/** Read again before each file is converted or sent: a queue can outlast its chip, chat or host. */
export const nativeChatAttachmentStillWanted = (
  { chips, isAbandoned, ownerStillCurrent }: NativeChatAttachmentAdmission,
  chipId: string
): boolean => !isAbandoned() && ownerStillCurrent() && chips.has(chipId)

/** One named pending chip per file; a path without one was refused and the composer said why. */
export function reserveNativeChatAttachmentChips(
  chips: NativeChatPendingAttachmentChips,
  paths: string[],
  serverOwned = false
): NativeChatReservedAttachment[] {
  return paths.flatMap((path) => {
    const chipId = chips.begin(undefined, basename(path), serverOwned)
    return chipId ? [{ path, chipId }] : []
  })
}

type NativeChatAttachmentUploadResult = {
  uploaded: { sourcePath: string; path: string; sourceIndex?: number }[]
  skipped: { sourcePath: string; reason: string; sourceIndex?: number }[]
  failed: { sourcePath: string; reason: string; sourceIndex?: number }[]
}

type NativeChatAttachmentSender = {
  /** Files per call; the host takes this many at once, so none waits after its check. */
  batchSize: number
  send: (paths: string[]) => Promise<NativeChatAttachmentUploadResult>
}

type PendingUploadOutcome = { kind: 'uploaded'; path: string } | { kind: 'failed'; reason: string }

/** One outcome per path in order; `sourceIndex` tells apart a file attached twice. */
async function sendNativeChatAttachmentBatch(
  { send }: NativeChatAttachmentSender,
  paths: string[]
): Promise<(PendingUploadOutcome | undefined)[]> {
  let result: NativeChatAttachmentUploadResult
  try {
    result = await send(paths)
  } catch (error) {
    const reason = extractIpcErrorMessage(error, '')
    return paths.map(() => ({ kind: 'failed', reason }))
  }
  const byIndex = new Map<number, PendingUploadOutcome>()
  const byPath = new Map<string, PendingUploadOutcome[]>()
  const record = (
    { sourcePath, sourceIndex }: { sourcePath: string; sourceIndex?: number },
    outcome: PendingUploadOutcome
  ): void => {
    if (sourceIndex !== undefined && sourceIndex >= 0 && sourceIndex < paths.length) {
      byIndex.set(sourceIndex, outcome)
    } else {
      byPath.set(sourcePath, [...(byPath.get(sourcePath) ?? []), outcome])
    }
  }
  result.uploaded.forEach((file) => record(file, { kind: 'uploaded', path: file.path }))
  result.skipped.forEach((file) =>
    record(file, {
      kind: 'failed',
      reason: describeDropSkipReason(file.reason) ?? file.reason
    })
  )
  result.failed.forEach((file) => record(file, { kind: 'failed', reason: file.reason }))
  return paths.map((path, index) => byIndex.get(index) ?? byPath.get(path)?.shift())
}

/** Upload paired-server files behind pending chips; Send waits, and removed chips must never attach. */
export function attachNativeChatSessionAttachmentPaths(args: {
  pending: NativeChatReservedAttachment[]
  owner: NativeChatRuntimeSessionAttachmentOwner
  chips: NativeChatPendingAttachmentChips
  options?: NativeChatAttachmentFocusOptions
  isAbandoned: () => boolean
  ownerStillCurrent: () => boolean
  setNotice: (notice: string | null) => void
}): Promise<void> {
  const { owner, ...rest } = args
  return attachNativeChatUploadedPaths({
    ...rest,
    prepare: async () => {
      const prepared = await prepareNativeChatSessionAttachmentUpload(owner)
      return prepared.ok
        ? {
            ok: true,
            batchSize: AGENT_SESSION_ATTACHMENT_UPLOAD_FILE_CONCURRENCY,
            send: (paths) => uploadNativeChatSessionAttachmentPaths(paths, prepared.target)
          }
        : prepared
    }
  })
}

/** Stage client files where a terminal-backed remote chat's agent runs, as a terminal drop does. */
export function attachNativeChatStagedAgentPaths(args: {
  pending: NativeChatReservedAttachment[]
  staging: NativeChatAttachmentStagingOwner
  chips: NativeChatPendingAttachmentChips
  options?: NativeChatAttachmentFocusOptions
  isAbandoned: () => boolean
  ownerStillCurrent: () => boolean
  setNotice: (notice: string | null) => void
}): Promise<void> {
  const { staging, ...rest } = args
  return attachNativeChatUploadedPaths({
    ...rest,
    prepare: async () => {
      const target = resolveNativeChatAgentStagingTarget(staging)
      if (!target) {
        return { ok: false, notice: nativeChatWorktreeNotReadyNotice() }
      }
      return {
        ok: true,
        // The host takes these one after another.
        batchSize: 1,
        send: async (paths) => {
          const { staged, skipped, failed } = await stageClientFilesForAgent(target, paths, () => {
            if (!rest.ownerStillCurrent()) {
              throw new Error(nativeChatAttachmentOwnerChangedNotice())
            }
          })
          return {
            uploaded: staged.map(({ sourcePath, hostPath }) => ({ sourcePath, path: hostPath })),
            skipped,
            failed
          }
        }
      }
    }
  })
}

async function attachNativeChatUploadedPaths(args: {
  pending: NativeChatReservedAttachment[]
  prepare: () => Promise<
    ({ ok: true } & NativeChatAttachmentSender) | { ok: false; notice: string }
  >
  chips: NativeChatPendingAttachmentChips
  options?: NativeChatAttachmentFocusOptions
  isAbandoned: () => boolean
  ownerStillCurrent: () => boolean
  setNotice: (notice: string | null) => void
}): Promise<void> {
  const { pending } = args
  if (pending.length === 0) {
    return
  }
  const dropAll = (): void => {
    for (const { chipId } of pending) {
      args.chips.drop(chipId)
    }
  }
  const stillWanted = ({ chipId }: NativeChatReservedAttachment): boolean =>
    nativeChatAttachmentStillWanted(args, chipId)
  const outcomes = new Map<NativeChatReservedAttachment, PendingUploadOutcome | undefined>()
  try {
    const sender = pending.some(stillWanted) ? await args.prepare() : null
    if (sender && !sender.ok) {
      dropAll()
      args.setNotice(sender.notice)
      return
    }
    const queue = [...pending]
    while (sender && queue.length > 0) {
      const batch: NativeChatReservedAttachment[] = []
      while (queue.length > 0 && batch.length < sender.batchSize) {
        const entry = queue.shift()!
        if (stillWanted(entry)) {
          batch.push(entry)
        }
      }
      if (batch.length > 0) {
        const sent = await sendNativeChatAttachmentBatch(
          sender,
          batch.map(({ path }) => path)
        )
        batch.forEach((entry, index) => outcomes.set(entry, sent[index]))
      }
    }
  } catch (error) {
    const reason = extractIpcErrorMessage(error, '')
    pending.forEach((entry) => outcomes.set(entry, { kind: 'failed', reason }))
  }
  if (args.isAbandoned()) {
    dropAll()
    return
  }
  if (!args.ownerStillCurrent()) {
    dropAll()
    args.setNotice(nativeChatAttachmentOwnerChangedNotice())
    return
  }
  const notAttached: { name: string; reason: string }[] = []
  const references: { id: string; path: string }[] = []
  for (const entry of pending) {
    const { path, chipId } = entry
    const outcome = outcomes.get(entry)
    if (!outcome || outcome.kind !== 'uploaded') {
      if (args.chips.drop(chipId)) {
        notAttached.push({ name: basename(path), reason: outcome?.reason ?? '' })
      }
      continue
    }
    if (isAgentInlineImagePath(outcome.path)) {
      args.chips.resolve(chipId, outcome.path, null, args.options)
      continue
    }
    references.push({ id: chipId, path: outcome.path })
  }
  // Insertions clear notices, so report failures afterward.
  if (references.length > 0) {
    args.chips.attachReferences(references, args.options)
  }
  if (notAttached.length > 0) {
    const [first] = notAttached
    const shared = notAttached.every(({ reason }) => reason === first?.reason) ? first?.reason : ''
    args.setNotice(
      nativeChatAttachFailedNotice(
        notAttached.map(({ name }) => name),
        shared
      )
    )
  }
}
