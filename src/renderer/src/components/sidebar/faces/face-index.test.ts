import { describe, expect, it } from 'vitest'
import { hashSeed } from '@winkfold/avatars/core'
import { BLOCKS_AVATARS } from '@winkfold/avatars/blocks'
import { DOODLES_AVATARS } from '@winkfold/avatars/doodles'
import { STAMPS_AVATARS } from '@winkfold/avatars/stamps'
import { FACE_POOL_SIZE, faceIndex, faceIndexes } from './face-index'

describe('faceIndexes', () => {
  it('matches the packs and Winkfold hashSeed', () => {
    expect(FACE_POOL_SIZE).toEqual({
      project: BLOCKS_AVATARS.length,
      workspace: DOODLES_AVATARS.length,
      bot: STAMPS_AVATARS.length
    })
    expect(faceIndex('bot', 'host/b1')).toBe(hashSeed('bot:host/b1') % STAMPS_AVATARS.length)
  })

  it('keeps faces distinct and stable as newer entries join, whatever the list order', () => {
    const base = Array.from({ length: 12 }, (_, i) => ({ id: `repo-${i}`, time: 1000 + i }))
    const before = faceIndexes('project', base)
    expect(new Set(before.values()).size).toBe(12)
    const grown = [{ id: 'late', time: 5000 }, ...base.toReversed()]
    const after = faceIndexes('project', grown)
    for (const { id } of base) {
      expect(after.get(id)).toBe(before.get(id))
    }
    expect([...after.values()].filter((v) => v === after.get('late'))).toHaveLength(1)
  })

  it('breaks time ties by id, keeps the earliest time per id and gives untimed ids their own hash', () => {
    const a = faceIndexes('workspace', [
      { id: 'b', time: 1 },
      { id: 'a', time: 1 },
      { id: 'a', time: 9 },
      { id: 'x', time: null },
      { id: 'y' }
    ])
    const b = faceIndexes('workspace', [
      { id: 'a', time: 1 },
      { id: 'b', time: 1 }
    ])
    expect(a.get('a')).toBe(b.get('a'))
    expect(a.get('b')).toBe(b.get('b'))
    expect(a.get('x')).toBe(faceIndex('workspace', 'x'))
    expect(a.get('y')).toBe(faceIndex('workspace', 'y'))
  })

  it('wraps evenly when a catalog outgrows the pool and reuses results for equal input', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ id: `bot-${i}`, time: i }))
    const map = faceIndexes('bot', many)
    expect(new Set([...map.values()].slice(0, 16)).size).toBe(16)
    expect(new Set([...map.values()].slice(16, 32)).size).toBe(16)
    expect(faceIndexes('bot', many)).toBe(map)
    expect(
      faceIndexes(
        'bot',
        many.map((e) => ({ ...e }))
      )
    ).toBe(map)
  })
})
