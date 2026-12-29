import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { NativeChatPendingAttachmentChips } from './native-chat-session-attachment-drop'

const mocks = vi.hoisted(() => ({
  prepare: vi.fn(),
  upload: vi.fn(),
  read: vi.fn(),
  stage: vi.fn(),
  save: vi.fn(),
  discard: vi.fn()
}))
vi.mock('../uploads/native-chat-session-attachment-upload', () => ({
  prepareNativeChatSessionAttachmentUpload: mocks.prepare,
  uploadNativeChatSessionAttachmentPaths: mocks.upload
}))
vi.mock('../uploads/native-chat-attachment-owner', () => ({
  resolveNativeChatAgentStagingTarget: () => ({ worktreePath: '/wt' })
}))
vi.mock('@/runtime/files/imports/agent-file-staging', () => ({
  stageClientFilesForAgent: mocks.stage
}))
vi.mock('@/runtime/files/reads/runtime-paged-file-read', () => ({
  readRuntimeFileBytes: mocks.read
}))

import { attachConvertingImages } from './native-chat-image-conversion'
import {
  attachNativeChatSessionAttachmentPaths,
  attachNativeChatStagedAgentPaths,
  type NativeChatReservedAttachment
} from './native-chat-session-attachment-drop'

class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  postMessage(): void {
    decodes.push(() => this.onmessage?.({ data: { ok: true, jpeg: new ArrayBuffer(1) } }))
  }
  terminate(): void {}
}

const OWNER = {
  kind: 'runtime-session' as const,
  environmentId: 'env-1',
  sessionId: 's-1',
  pairingRevision: 1
}
let decodes: (() => void)[] = []
let live: Set<string>
let current = true
let abandoned = false
const setNotice = vi.fn()

const chips = {
  begin: () => null,
  has: (id) => live.has(id),
  resolve: vi.fn((id: string) => live.delete(id)),
  drop: vi.fn((id: string) => live.delete(id)),
  attachReferences: vi.fn(() => true)
} satisfies NativeChatPendingAttachmentChips
const common = () => ({
  chips,
  isAbandoned: () => abandoned,
  ownerStillCurrent: () => current,
  setNotice
})
const reserve = (...paths: string[]): NativeChatReservedAttachment[] =>
  paths.map((path) => {
    live.add(path)
    return { path, chipId: path }
  })
const uploadedPaths = (): string[] => mocks.upload.mock.calls.flatMap(([paths]) => paths)
const convert = (picked: NativeChatReservedAttachment[], attach = vi.fn(async () => {})) => ({
  attach,
  done: attachConvertingImages(picked, { destination: 'temp', attach, ...common() })
})

beforeEach(() => {
  decodes = []
  live = new Set()
  current = true
  abandoned = false
  vi.clearAllMocks()
  mocks.prepare.mockReset().mockResolvedValue({ ok: true, target: {} })
  mocks.upload.mockReset().mockImplementation(async (paths: string[]) => ({
    uploaded: paths.map((path, sourceIndex) => ({
      sourcePath: path,
      path: `/host${path}`,
      sourceIndex
    })),
    skipped: [],
    failed: []
  }))
  mocks.read
    .mockReset()
    .mockImplementation(async () => ({ kind: 'ok', bytes: new Uint8Array(new ArrayBuffer(1)) }))
  mocks.save.mockReset().mockImplementation(async ({ name }) => `/temp/${name}.jpg`)
  vi.stubGlobal('Worker', FakeWorker)
  vi.stubGlobal('window', {
    api: { fs: { saveConvertedImage: mocks.save, discardConvertedImages: mocks.discard } }
  })
})

afterEach(() => vi.unstubAllGlobals())

it.each([
  ['its chip was removed', () => live.delete('/b.png')],
  ['the chat left the host', () => (current = false)],
  ['the composer closed to sends', () => (abandoned = true)]
])('uploads nothing once %s while the host was being checked', async (_name, change) => {
  mocks.prepare.mockImplementation(async () => {
    change()
    return { ok: true, target: {} }
  })
  await attachNativeChatSessionAttachmentPaths({
    pending: reserve('/b.png'),
    owner: OWNER,
    ...common()
  })
  expect(mocks.upload).not.toHaveBeenCalled()
  expect(live.size).toBe(0)
})

it('checks each queued file again when its turn comes', async () => {
  const pending = reserve('/1.png', '/2.png', '/3.png', '/4.png', '/5.png')
  mocks.upload.mockImplementationOnce(async (paths: string[]) => {
    live.delete('/4.png')
    return {
      uploaded: paths.map((path) => ({ sourcePath: path, path: `/host${path}` })),
      skipped: [],
      failed: []
    }
  })
  await attachNativeChatSessionAttachmentPaths({ pending, owner: OWNER, ...common() })
  expect(uploadedPaths()).toEqual(['/1.png', '/2.png', '/3.png', '/5.png'])
  expect(chips.resolve.mock.calls.map(([id]) => id)).toEqual([
    '/1.png',
    '/2.png',
    '/3.png',
    '/5.png'
  ])
  expect(setNotice).not.toHaveBeenCalled()
})

it('stages no further file for a terminal agent once the chat left its host', async () => {
  mocks.stage.mockImplementation(async (_target, paths: string[]) => {
    current = false
    return {
      staged: paths.map((path) => ({ sourcePath: path, hostPath: `/wt${path}` })),
      skipped: [],
      failed: []
    }
  })
  await attachNativeChatStagedAgentPaths({
    pending: reserve('/1.png', '/2.png'),
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the staging target resolver is mocked and ignores it.
    staging: {} as never,
    ...common()
  })
  expect(mocks.stage.mock.calls.flatMap(([, paths]) => paths)).toEqual(['/1.png'])
  expect(chips.resolve).not.toHaveBeenCalled()
  expect(live.size).toBe(0)
})

it('drops an image removed while it waited to convert, without reading it', async () => {
  const { attach, done } = convert(reserve('/a.heic', '/b.heic'))
  await vi.waitFor(() => expect(decodes).toHaveLength(1))
  live.delete('/b.heic')
  decodes[0]!()
  await done
  expect(mocks.read).toHaveBeenCalledTimes(1)
  expect(attach).toHaveBeenCalledWith(
    [{ path: '/temp/a.heic.jpg', chipId: '/a.heic' }],
    expect.any(Function)
  )
  expect(mocks.discard).toHaveBeenCalledWith(['/temp/a.heic.jpg'])
})

it('saves no copy for an image removed while it decoded', async () => {
  const { attach, done } = convert(reserve('/a.heic'))
  await vi.waitFor(() => expect(decodes).toHaveLength(1))
  live.delete('/a.heic')
  decodes[0]!()
  await done
  expect(mocks.save).not.toHaveBeenCalled()
  expect(attach).not.toHaveBeenCalled()
})

it('deletes a copy saved just as its chat left the host, and attaches nothing', async () => {
  mocks.save.mockImplementation(async () => {
    current = false
    return '/temp/a.jpg'
  })
  const { attach, done } = convert(reserve('/a.heic'))
  await vi.waitFor(() => expect(decodes).toHaveLength(1))
  decodes[0]!()
  await done
  expect(attach).not.toHaveBeenCalled()
  expect(mocks.discard).toHaveBeenCalledWith(['/temp/a.jpg'])
  expect(live.size).toBe(0)
  expect(setNotice).toHaveBeenCalledTimes(1)
})
