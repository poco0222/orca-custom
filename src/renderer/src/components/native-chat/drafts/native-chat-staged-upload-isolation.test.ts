import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AgentSessionAttachmentPathUploadResult,
  AgentSessionAttachmentUploadProgressEvent
} from '../../../../../shared/agent-session/agent-session-attachments'
import type { NativeChatRuntimeSessionAttachmentOwner } from '../attachments/uploads/native-chat-attachment-owner'
import * as staging from './native-chat-draft-attachment-staging'
import * as uploads from './native-chat-staged-upload-states'

type Target = { environmentId: string; sessionId: string }
type Call = {
  target: Target
  requestId: string
  settle: (result: AgentSessionAttachmentPathUploadResult) => void
  fail: (reason: string) => void
}

const mocks = vi.hoisted(() => ({
  prepare: vi.fn(),
  upload: vi.fn(),
  abort: vi.fn(),
  hostState: new Map<string, string>(),
  regained: new Map<string, Set<() => void>>()
}))

vi.mock('../attachments/uploads/native-chat-session-attachment-upload', () => ({
  prepareNativeChatSessionAttachmentUpload: mocks.prepare,
  uploadNativeChatSessionAttachmentPaths: mocks.upload,
  abortNativeChatSessionAttachmentUpload: mocks.abort
}))
vi.mock('../attachments/uploads/native-chat-attachment-owner', () => ({
  resolveNativeChatRuntimeSessionAttachmentOwner: (session: {
    sessionId: string
    runtimeEnvironmentId: string
  }) => ownerOf(session.runtimeEnvironmentId, session.sessionId)
}))
vi.mock('@/store/slices/runtime-status/views/runtime-status-owner', () => ({
  readRuntimeHostStatusEntry: (environmentId: string) => environmentId
}))
vi.mock('@/runtime/hosts/connections/runtime-host-connection-state', () => ({
  runtimeHostConnectionStateForEntry: (environmentId: string) =>
    mocks.hostState.get(environmentId) ?? 'connected'
}))
vi.mock('@/runtime/hosts/display/execution-host-display-label', () => ({
  selectExecutionHostDisplayLabel: () => 'Remote'
}))
vi.mock('@/runtime/hosts/connections/runtime-host-contact-regained', () => ({
  subscribeRuntimeHostContactRegained: (environmentId: string, listener: () => void) => {
    const listeners = mocks.regained.get(environmentId) ?? new Set()
    mocks.regained.set(environmentId, listeners)
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
}))

const ownerOf = (
  environmentId: string,
  sessionId: string
): NativeChatRuntimeSessionAttachmentOwner => ({
  kind: 'runtime-session',
  environmentId,
  sessionId,
  pairingRevision: 1
})

const PATH = '/tmp/shot.png'
const A = 'agent-session:a'
const B = 'agent-session:b'
const DRAFT = 'agent-session:draft'
let calls: Call[] = []
// The listener is registered once per module, so it outlives each test's window.
let progress: ((event: AgentSessionAttachmentUploadProgressEvent) => void) | null = null

const stateOf = (scope: string, path = PATH) => uploads.getNativeChatStagedUploadState(scope, path)
const retry = (scope: string, path = PATH) => {
  const state = stateOf(scope, path)
  if (state?.status === 'failed') {
    uploads.retryNativeChatStagedUpload(state)
  }
}

async function start(scope: string, environmentId: string, sessionId: string): Promise<Call> {
  const before = calls.length
  staging.stageNativeChatDraftFile(scope, PATH)
  await staging.startNativeChatStagedUploads(scope, ownerOf(environmentId, sessionId), [PATH])
  expect(calls).toHaveLength(before + 1)
  return calls[before]!
}

const send = (scope: string) => ({ text: `@${PATH}`, attachments: [], scope })
const sent = (call: Call, bytes: number): void =>
  progress?.({ requestId: call.requestId, sourcePath: PATH, sentBytes: bytes, totalBytes: 100 })
const uploaded = (path: string): AgentSessionAttachmentPathUploadResult => ({
  uploaded: [{ sourcePath: PATH, path }],
  skipped: [],
  failed: []
})

describe('staged uploads of one path to several chats and hosts', () => {
  beforeEach(() => {
    calls = []
    mocks.hostState.clear()
    mocks.abort.mockReset()
    mocks.prepare.mockReset().mockImplementation(async (owner: Target) => ({
      ok: true,
      target: { environmentId: owner.environmentId, sessionId: owner.sessionId }
    }))
    mocks.upload.mockReset().mockImplementation(
      (_paths: string[], target: Target, requestId: string) =>
        new Promise((resolve, reject) => {
          calls.push({
            target,
            requestId,
            settle: resolve,
            fail: (reason) => reject(new Error(reason))
          })
        })
    )
    vi.stubGlobal('window', {
      api: {
        fs: {
          onAgentSessionAttachmentUploadProgress: (listener: NonNullable<typeof progress>) => {
            progress = listener
            return () => {}
          }
        }
      }
    })
  })

  afterEach(async () => {
    for (const scope of [A, B, DRAFT]) {
      staging.releaseNativeChatStagedFiles(scope)
    }
    calls.forEach((call) => call.fail('cleanup'))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

  it('keeps a failure and its Retry in the chat that failed', async () => {
    const first = await start(A, 'host-1', 'a')
    const second = await start(B, 'host-2', 'b')
    sent(second, 30)
    first.fail('Link dropped')
    await vi.waitFor(() =>
      expect(stateOf(A)).toMatchObject({ status: 'failed', reason: 'Link dropped' })
    )
    expect(stateOf(B)).toMatchObject({ status: 'uploading', sentBytes: 30 })

    second.fail('Too big')
    await vi.waitFor(() =>
      expect(stateOf(B)).toMatchObject({ status: 'failed', reason: 'Too big' })
    )
    retry(A)
    await vi.waitFor(() => expect(calls).toHaveLength(3))
    expect(calls[2]!.target).toEqual({ environmentId: 'host-1', sessionId: 'a' })
    expect(stateOf(B)).toMatchObject({ status: 'failed', reason: 'Too big' })
  })

  it('settles and releases one chat without clearing the other', async () => {
    const first = await start(A, 'host-1', 'a')
    const second = await start(B, 'host-1', 'b')
    sent(first, 40)
    second.settle(uploaded('/host/b.png'))
    await vi.waitFor(() => expect(stateOf(B)).toBeUndefined())
    expect(stateOf(A)).toMatchObject({ status: 'uploading', sentBytes: 40 })

    first.fail('Link dropped')
    await vi.waitFor(() => expect(stateOf(A)).toMatchObject({ status: 'failed' }))
    staging.releaseNativeChatStagedFiles(A)
    expect(stateOf(A)).toBeUndefined()
    expect(staging.hasNativeChatStagedFiles(B)).toBe(true)
  })

  it('ignores the host a chat left when its upload fails late', async () => {
    const left = await start(A, 'host-1', 'a')
    const current = await start(A, 'host-2', 'a')
    sent(current, 20)
    current.fail('Too big')
    await vi.waitFor(() => expect(stateOf(A)).toMatchObject({ reason: 'Too big' }))
    left.fail('Link dropped')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(stateOf(A)).toMatchObject({ reason: 'Too big' })
    retry(A)
    await vi.waitFor(() => expect(calls).toHaveLength(3))
    expect(calls[2]!.target.environmentId).toBe('host-2')
  })

  it('cancels a send to one host without cancelling the same file going to another', async () => {
    const other = await start(A, 'host-2', 'a')
    const captured = staging.captureNativeChatStagedInput(A, send(A))
    staging.reconcileNativeChatStagedDraft(A, { text: '', images: [] })
    const stop = new AbortController()
    const prepared = captured.prepare(
      send(A),
      { sessionId: 'a', runtimeEnvironmentId: 'host-1' },
      { signal: stop.signal }
    )
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    stop.abort('dismiss')
    await expect(prepared).rejects.toThrow('Upload cancelled.')
    await vi.waitFor(() => expect(mocks.abort).toHaveBeenCalledWith(calls[1]!.requestId))
    expect(mocks.abort).not.toHaveBeenCalledWith(other.requestId)
    captured.release()
  })

  it('reports progress to a send whose draft moved, and only from its own upload', async () => {
    const own = await start(DRAFT, 'host-1', 'a')
    const other = await start(B, 'host-2', 'b')
    const captured = staging.captureNativeChatStagedInput(DRAFT, send(DRAFT))
    const onProgress = vi.fn()
    const prepared = captured.prepare(
      send(DRAFT),
      { sessionId: 'a', runtimeEnvironmentId: 'host-1' },
      { onProgress }
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    staging.moveNativeChatStagedFiles(DRAFT, A)
    sent(other, 80)
    expect(onProgress).not.toHaveBeenCalled()
    sent(own, 10)
    expect(onProgress).toHaveBeenCalledTimes(1)
    expect(stateOf(A)).toMatchObject({ status: 'uploading', sentBytes: 10 })
    expect(stateOf(DRAFT)).toBeUndefined()

    own.settle(uploaded('/host/a.png'))
    await expect(prepared).resolves.toMatchObject({ text: '@/host/a.png' })
    captured.release()
  })

  it('keeps the running upload when a failed draft moves onto it', async () => {
    const failed = await start(DRAFT, 'host-1', 'a')
    failed.fail('Link dropped')
    await vi.waitFor(() => expect(stateOf(DRAFT)).toMatchObject({ status: 'failed' }))
    const running = await start(A, 'host-1', 'a')
    staging.moveNativeChatStagedFiles(DRAFT, A)
    sent(running, 60)
    expect(stateOf(A)).toMatchObject({ status: 'uploading', sentBytes: 60 })
  })

  it('retries only the chats of the host that came back', async () => {
    mocks.hostState.set('host-1', 'reconnecting').set('host-2', 'reconnecting')
    ;(await start(A, 'host-1', 'a')).fail('disconnected')
    await vi.waitFor(() => expect(stateOf(A)).toMatchObject({ unreachable: true }))
    ;(await start(B, 'host-2', 'b')).fail('disconnected')
    await vi.waitFor(() => expect(stateOf(B)).toMatchObject({ unreachable: true }))

    mocks.regained.get('host-1')?.forEach((listener) => listener())
    await vi.waitFor(() => expect(calls).toHaveLength(3))
    expect(calls[2]!.target).toEqual({ environmentId: 'host-1', sessionId: 'a' })
    expect(stateOf(B)).toMatchObject({ status: 'failed', unreachable: true })
    expect(mocks.regained.get('host-2')?.size).toBe(1)
  })
})
