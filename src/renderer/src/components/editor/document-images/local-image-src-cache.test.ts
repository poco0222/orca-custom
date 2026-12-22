import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  blobUrlCache,
  cacheLocalImageBlob,
  resetLocalImageCacheState,
  unpinLocalImageCache
} from './local-image-src-cache'
import { pinLocalImageCacheKey } from './local-image-cache-pinning'

const MIB = 1024 * 1024
let revoked: string[] = []

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'queueMicrotask'] })
  revoked = []
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void revoked.push(url))
})
afterEach(() => {
  resetLocalImageCacheState()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function showAndHide(keys: readonly string[], byteLength: number): void {
  for (const key of keys) {
    pinLocalImageCacheKey(key)
    expect(cacheLocalImageBlob(key, `blob:${key}`, byteLength)).toBe(true)
  }
  for (const key of keys) {
    unpinLocalImageCache(key)
  }
  vi.advanceTimersByTime(0)
  vi.runAllTicks()
}
const keysOf = (count: number): string[] => Array.from({ length: count }, (_, i) => `image-${i}`)

it('keeps just-hidden images past the reusable byte limit until their grace ends', () => {
  const keys = keysOf(5)
  showAndHide(keys, 10 * MIB)
  expect([...blobUrlCache.keys()]).toEqual(keys)

  vi.advanceTimersByTime(30_001)
  expect([...blobUrlCache.keys()]).toEqual(keys.slice(2))
  expect(revoked).toEqual(['blob:image-0', 'blob:image-1'])
})

it('never retains more than 48 hidden images, even inside their grace', () => {
  const keys = keysOf(60)
  showAndHide(keys, 1024)
  expect([...blobUrlCache.keys()]).toEqual(keys.slice(12))
  expect(revoked).toHaveLength(12)
})

it('drops hidden images in grace, oldest first, before refusing one on screen', () => {
  showAndHide(keysOf(4), 30 * MIB)
  pinLocalImageCacheKey('visible')
  expect(cacheLocalImageBlob('visible', 'blob:visible', 40 * MIB)).toBe(true)
  expect([...blobUrlCache.keys()]).toEqual(['image-2', 'image-3', 'visible'])
})
