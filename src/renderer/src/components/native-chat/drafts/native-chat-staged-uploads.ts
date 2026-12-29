import { createNonSecureContextUuid as createUuidV4 } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { formatNativeChatFileReference } from '../../../../../shared/native-chat/input/composer/agent-image-paste'
import { nativeChatTextAttachmentParts } from '../../../../../shared/native-chat/attachments/native-chat-text-attachment-references'
import { describeDropSkipReason } from '@/lib/files/drop/drop-skip-reason-copy'
import { extractIpcErrorMessage } from '@/runtime/errors/ipc-error'
import type { NativeChatRuntimeSessionAttachmentOwner } from '../attachments/uploads/native-chat-attachment-owner'
import {
  abortStagedUploadRequests,
  runWithUploadSlot,
  type StagedUploadRequests
} from './native-chat-staged-upload-queue'
import * as failure from './native-chat-staged-upload-failure'
import * as states from './native-chat-staged-upload-states'

type Owner = NativeChatRuntimeSessionAttachmentOwner

export type StagedUploadStore = {
  scope: string
  paths: Set<string>
  uploads: Map<string, Map<string, Promise<string>>>
  activeRequests: StagedUploadRequests
}

const requestsTo = (store: StagedUploadStore, paths: readonly string[], target: string) =>
  paths.flatMap((path) =>
    [...(store.activeRequests.get(path) ?? [])].flatMap(([requestId, to]) =>
      to === target ? [{ path, requestId }] : []
    )
  )

async function startUploadsForOwner(
  current: () => StagedUploadStore,
  owner: Owner,
  paths: readonly string[]
) {
  const { scope, paths: held } = current()
  paths.filter((p) => held.has(p)).forEach((p) => states.claimStagedUploadState(scope, p, owner))
  const uploader = await import('../attachments/uploads/native-chat-session-attachment-upload')
  await failure.loadNativeChatStagedUploadHostWait()
  const prepared = await uploader.prepareNativeChatSessionAttachmentUpload(owner)
  if (!prepared.ok) {
    return prepared
  }
  states.ensureStagedUploadProgressSubscription()
  const ownerFiles = current()
  const target = prepared.target
  const key = JSON.stringify(target)
  const uploads = ownerFiles.uploads.get(key) ?? new Map<string, Promise<string>>()
  ownerFiles.uploads.set(key, uploads)
  for (const source of paths.filter((p) => ownerFiles.paths.has(p))) {
    if (uploads.has(source)) {
      const [running] = requestsTo(ownerFiles, [source], key)
      states.showStagedUploadRequest(ownerFiles.scope, source, owner, running?.requestId)
      continue
    }
    const requestId = createUuidV4()
    const requests = ownerFiles.activeRequests.get(source) ?? new Map<string, string>()
    requests.set(requestId, key)
    ownerFiles.activeRequests.set(source, requests)
    states.beginStagedUploadRequest(ownerFiles.scope, source, owner, requestId)
    const clearReq = (): void => {
      const a = current().activeRequests.get(source)
      a?.delete(requestId)
      void (!a?.size && current().activeRequests.delete(source))
    }
    const saved = runWithUploadSlot(target.environmentId, requestId, () =>
      uploader.uploadNativeChatSessionAttachmentPaths([source], target, requestId)
    ).then((res) => {
      clearReq()
      const up = res.uploaded.find((f) => f.sourcePath === source)
      if (up) {
        states.endStagedUploadRequest(requestId)
        return up.path
      }
      const sk = res.skipped.find((f) => f.sourcePath === source)
      // A skip is the host's own answer; a failed entry may be the dropped link itself.
      throw sk
        ? failure.hostAnsweredUploadError(describeDropSkipReason(sk.reason) ?? sk.reason)
        : new Error(res.failed.find((f) => f.sourcePath === source)?.reason || 'Upload failed.')
    })
    uploads.set(source, saved)
    void saved.catch((err) => {
      clearReq()
      const store = current()
      if (store.uploads.get(key)?.get(source) === saved) {
        store.uploads.get(key)?.delete(source)
      }
      states.endStagedUploadRequest(
        requestId,
        store.paths.has(source)
          ? failure.failedState(
              extractIpcErrorMessage(err, 'Upload failed.'),
              store.scope,
              source,
              owner,
              err
            )
          : undefined
      )
    })
  }
  return { ok: true as const, key, uploads }
}

export async function runStagedUploadsForOwner(
  current: () => StagedUploadStore,
  owner: Owner,
  paths: readonly string[]
): Promise<void> {
  const fail = (reason: string, cause?: unknown) =>
    paths.forEach((p) => {
      const store = current()
      if (store.paths.has(p)) {
        states.failStagedUploadBeforeRequest(
          failure.failedState(reason, store.scope, p, owner, cause)
        )
      }
    })
  try {
    const started = await startUploadsForOwner(current, owner, paths)
    if (!started.ok) {
      fail(started.notice, failure.hostAnsweredUploadError(started.notice))
    }
  } catch (err) {
    fail(extractIpcErrorMessage(err, 'Upload failed.'), err)
  }
}

export type StagedUploadPrepareControls = { onProgress?: () => void; signal?: AbortSignal }

const abortError = (reason: unknown): Error =>
  new Error(reason === 'stalled' ? 'Upload stalled.' : 'Upload cancelled.')

export async function prepareStagedInputUploads<
  T extends {
    text: string
    attachments?: readonly { path: string; connectionId?: string | null }[]
  }
>(
  current: () => StagedUploadStore,
  input: T,
  paths: readonly string[],
  session: { sessionId: string; runtimeEnvironmentId: string },
  controls?: StagedUploadPrepareControls,
  canAbort?: (path: string) => boolean
): Promise<T> {
  const signal = controls?.signal
  if (signal?.aborted) {
    throw abortError(signal.reason)
  }
  const { resolveNativeChatRuntimeSessionAttachmentOwner } =
    await import('../attachments/uploads/native-chat-attachment-owner')
  const owner = resolveNativeChatRuntimeSessionAttachmentOwner(session)
  if (owner.kind !== 'runtime-session') {
    throw new Error('The chat attachment host is unavailable.')
  }
  const started = await startUploadsForOwner(current, owner, paths)
  if (!started.ok) {
    throw new Error(started.notice)
  }
  const settled = new Set<string>()
  const abortNow = () => {
    const isStalled = signal?.reason === 'stalled'
    const targets = paths.filter((p) => !settled.has(p) && (isStalled || !canAbort || canAbort(p)))
    const store = current()
    const stopped = requestsTo(store, targets, started.key)
    abortStagedUploadRequests(store.activeRequests, targets, started.key)
    targets.forEach((p) => store.uploads.get(started.key)?.delete(p))
    stopped.forEach(({ path, requestId }) =>
      states.endStagedUploadRequest(
        requestId,
        isStalled && store.paths.has(path)
          ? failure.failedState('Upload stalled', store.scope, path, owner)
          : undefined
      )
    )
    return abortError(signal?.reason)
  }
  if (signal?.aborted) {
    throw abortNow()
  }
  let ended = false
  // By request, so another chat's upload of this file never counts as this send moving.
  const unsubscribe = controls?.onProgress
    ? states.subscribeStagedUploadProgress(
        requestsTo(current(), paths, started.key).map(({ requestId }) => requestId),
        () => void (!ended && !signal?.aborted && controls.onProgress?.())
      )
    : () => {}
  let onAbort: (() => void) | undefined
  try {
    const uploadsPromise = Promise.all(
      paths.map(async (p) => {
        const remote = await started.uploads.get(p)!
        settled.add(p)
        if (!ended && !signal?.aborted) {
          controls?.onProgress?.()
        }
        return [p, remote] as const
      })
    )
    const entries = await (signal
      ? new Promise<readonly (readonly [string, string])[]>((resolve, reject) => {
          onAbort = () => reject(abortNow())
          if (signal.aborted) {
            return onAbort()
          }
          signal.addEventListener('abort', onAbort, { once: true })
          void uploadsPromise.then(resolve, reject)
        })
      : uploadsPromise)
    const uploaded = new Map(entries)
    return {
      ...input,
      text: nativeChatTextAttachmentParts(input.text, true, (p) => uploaded.has(p))
        .map((part) =>
          part.path ? formatNativeChatFileReference(uploaded.get(part.path)!) : part.text
        )
        .join(''),
      attachments: input.attachments?.map((img) => ({
        ...img,
        path: uploaded.get(img.path) ?? img.path
      }))
    }
  } finally {
    ended = true
    unsubscribe()
    void (onAbort && signal?.removeEventListener('abort', onAbort))
  }
}
