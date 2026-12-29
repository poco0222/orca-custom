// What each chat shows for its staged files: one state per draft scope and path, for the host it last uploaded to.
import { useCallback, useSyncExternalStore } from 'react'
import type { AgentSessionAttachmentUploadProgressEvent } from '../../../../../shared/agent-session/agent-session-attachments'
import type { NativeChatRuntimeSessionAttachmentOwner } from '../attachments/uploads/native-chat-attachment-owner'
import { syncHostWatches } from './native-chat-staged-upload-failure'

type Owner = NativeChatRuntimeSessionAttachmentOwner
type UploadingState = {
  status: 'uploading'
  sentBytes: number
  totalBytes: number
  requestId: string
}
export type NativeChatFailedStagedUpload = {
  status: 'failed'
  reason: string
  scope: string
  path: string
  owner: Owner
  // Failed while its host was down, so it retries when contact returns.
  unreachable?: true
}
export type NativeChatStagedUploadState = UploadingState | NativeChatFailedStagedUpload

type Entry = { scope: string; path: string; owner: string; state?: NativeChatStagedUploadState }
type Request = { entry: Entry | null; path: string; sentBytes: number; totalBytes: number }

const entries = new Map<string, Entry>()
// By request, so progress finds its upload in O(1) and follows it through draft moves.
const requests = new Map<string, Request>()
const failures = new Set<NativeChatFailedStagedUpload>()
const listeners = new Map<string, Set<() => void>>()
const progressListeners = new Map<string, Set<(sentBytes: number) => void>>()
let progressSubscribed = false
let retryHandler: ((scope: string, owner: Owner, path: string) => void) | null = null

const entryKey = (scope: string, path: string): string => `${scope}\0${path}`
const ownerKey = (o: Owner): string =>
  JSON.stringify([o.environmentId, o.pairingRevision, o.sessionId])

function addTo<T>(map: Map<string, Set<T>>, key: string, value: T): () => void {
  const set = map.get(key) ?? new Set<T>()
  map.set(key, set)
  set.add(value)
  return () => {
    set.delete(value)
    if (!set.size && map.get(key) === set) {
      map.delete(key)
    }
  }
}

export const setNativeChatStagedUploadRetryHandler = (h: NonNullable<typeof retryHandler>) =>
  void (retryHandler = h)

/** Retries exactly the upload that failed: its own chat, host and file. */
export const retryNativeChatStagedUpload = (failed: NativeChatFailedStagedUpload): void =>
  retryHandler?.(failed.scope, failed.owner, failed.path)

export const getNativeChatStagedUploadState = (
  scope: string,
  path: string
): NativeChatStagedUploadState | undefined => entries.get(entryKey(scope, path))?.state

function setEntryState(entry: Entry, next?: NativeChatStagedUploadState): void {
  const key = entryKey(entry.scope, entry.path)
  const prev = entry.state
  // A released or merged-away entry no longer shows anywhere.
  if (entries.get(key) !== entry || prev === next) {
    return
  }
  entry.state = next
  if (prev?.status === 'failed') {
    failures.delete(prev)
  }
  if (next?.status === 'failed') {
    failures.add(next)
  }
  syncHostWatches(prev, next, failures, retryNativeChatStagedUpload)
  listeners.get(key)?.forEach((listener) => listener())
}

/** Makes `owner` the host this chat's file shows; what an earlier host reports later stays hidden. */
export function claimStagedUploadState(scope: string, path: string, owner: Owner): void {
  const key = entryKey(scope, path)
  const entry = entries.get(key)
  const next = ownerKey(owner)
  if (!entry) {
    entries.set(key, { scope, path, owner: next })
  } else if (entry.owner !== next) {
    setEntryState(entry, undefined)
    entry.owner = next
  }
}

/** The file's entry while `owner` holds it; a file staged again since the claim gets a new one. */
function ownedEntry(scope: string, path: string, owner: Owner): Entry | null {
  const key = entryKey(scope, path)
  if (!entries.has(key)) {
    claimStagedUploadState(scope, path, owner)
  }
  const entry = entries.get(key)
  return entry?.owner === ownerKey(owner) ? entry : null
}

/** Shows a failure from before any request began, unless this host already has one running. */
export function failStagedUploadBeforeRequest(failed: NativeChatFailedStagedUpload): void {
  const entry = ownedEntry(failed.scope, failed.path, failed.owner)
  if (entry && entry.state?.status !== 'uploading') {
    setEntryState(entry, failed)
  }
}

/** Shows this host's own running request again, or clears a failure its finished upload outlived. */
export function showStagedUploadRequest(
  scope: string,
  path: string,
  owner: Owner,
  requestId?: string
): void {
  const entry = ownedEntry(scope, path, owner)
  const request = requestId === undefined ? undefined : requests.get(requestId)
  if (!entry || (entry.state?.status === 'uploading' && entry.state.requestId === requestId)) {
    return
  }
  if (request && requestId !== undefined) {
    const { sentBytes, totalBytes } = request
    request.entry = entry
    setEntryState(entry, { status: 'uploading', sentBytes, totalBytes, requestId })
  } else if (entry.state?.status === 'failed') {
    setEntryState(entry, undefined)
  }
}

export function beginStagedUploadRequest(
  scope: string,
  path: string,
  owner: Owner,
  requestId: string
): void {
  requests.set(requestId, { entry: null, path, sentBytes: 0, totalBytes: 0 })
  showStagedUploadRequest(scope, path, owner, requestId)
}

/** Ends a request, showing `next` only if the file still shows that request. */
export function endStagedUploadRequest(
  requestId: string,
  next?: NativeChatFailedStagedUpload
): void {
  const entry = requests.get(requestId)?.entry
  requests.delete(requestId)
  if (entry?.state?.status === 'uploading' && entry.state.requestId === requestId) {
    setEntryState(entry, next)
  }
}

export function ensureStagedUploadProgressSubscription(): void {
  const subscribe =
    typeof window === 'undefined'
      ? undefined
      : window.api?.fs?.onAgentSessionAttachmentUploadProgress
  if (progressSubscribed || typeof subscribe !== 'function') {
    return
  }
  progressSubscribed = true
  subscribe((event: AgentSessionAttachmentUploadProgressEvent) => {
    const { requestId, sentBytes, totalBytes } = event
    const request = requests.get(requestId)
    if (
      request?.path !== event.sourcePath ||
      (request.sentBytes === sentBytes && request.totalBytes === totalBytes)
    ) {
      return
    }
    request.sentBytes = sentBytes
    request.totalBytes = totalBytes
    const { entry } = request
    if (entry?.state?.status === 'uploading' && entry.state.requestId === requestId) {
      setEntryState(entry, { status: 'uploading', sentBytes, totalBytes, requestId })
    }
    progressListeners.get(requestId)?.forEach((listener) => listener(sentBytes))
  })
}

/** Calls back each time one of these requests has sent more bytes than before. */
export function subscribeStagedUploadProgress(
  requestIds: readonly string[],
  listener: () => void
): () => void {
  const stops = requestIds.map((requestId) => {
    let last = requests.get(requestId)?.sentBytes ?? 0
    return addTo(progressListeners, requestId, (sentBytes) => {
      if (sentBytes > last) {
        last = sentBytes
        listener()
      }
    })
  })
  return () => stops.forEach((stop) => stop())
}

export function clearStagedUploadState(scope: string, path: string): void {
  const key = entryKey(scope, path)
  const entry = entries.get(key)
  if (entry) {
    setEntryState(entry, undefined)
    entries.delete(key)
  }
}

/** A draft moved: its states follow it, but never replace an upload still running where it lands. */
export function moveStagedUploadStates(from: string, to: string, paths: Iterable<string>): void {
  for (const path of paths) {
    const moving = entries.get(entryKey(from, path))
    if (!moving) {
      continue
    }
    const { state } = moving
    const there = entries.get(entryKey(to, path))
    clearStagedUploadState(from, path)
    if (there?.state?.status === 'uploading' && state?.status !== 'uploading') {
      continue
    }
    clearStagedUploadState(to, path)
    moving.scope = to
    entries.set(entryKey(to, path), moving)
    setEntryState(moving, state?.status === 'failed' ? { ...state, scope: to } : state)
  }
}

/** Without a scope (settled history) nothing is staged, so no upload shows. */
export function useNativeChatStagedUploadState(
  scope: string | null | undefined,
  path: string | null | undefined
): NativeChatStagedUploadState | undefined {
  const key = scope && path ? entryKey(scope, path) : null
  const subscribe = useCallback(
    (listener: () => void) => (key ? addTo(listeners, key, listener) : () => {}),
    [key]
  )
  const snapshot = useCallback(() => (key ? entries.get(key)?.state : undefined), [key])
  return useSyncExternalStore(subscribe, snapshot, () => undefined)
}

export const uploadProgressPercent = (st?: NativeChatStagedUploadState) =>
  st?.status !== 'uploading'
    ? undefined
    : st.totalBytes > 0
      ? Math.min(100, Math.round((st.sentBytes / st.totalBytes) * 100))
      : 0
