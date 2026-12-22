// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useNewBotPicture } from './use-new-bot-picture'

describe("a new bot's mascot look", () => {
  const dressed = (host: { colors: boolean; outfits: boolean }) => {
    const { result } = renderHook(() => useNewBotPicture(host, 'H1'))
    act(() => {
      result.current.onColorChange?.('#f4c4cf')
      result.current.onOutfitChange?.('tie')
    })
    return result.current
  }

  it('is made on the picked tile color and outfit', () => {
    expect(dressed({ colors: true, outfits: true })).toMatchObject({
      avatar: 'mascot:H1',
      avatarColor: '#f4c4cf',
      avatarOutfit: 'tie'
    })
  })

  it('leaves off what the host cannot store', () => {
    const picture = dressed({ colors: true, outfits: false })
    expect(picture.avatarColor).toBe('#f4c4cf')
    expect(picture.avatarOutfit).toBeUndefined()
  })
})

describe('unsaved-picture tracking', () => {
  it('marks any picture change dirty, until reset, so leaving confirms the discard', () => {
    const { result } = renderHook(() => useNewBotPicture({ colors: true, outfits: true }))
    expect(result.current.dirty).toBe(false)
    act(() => result.current.onUpload('cGln', -1))
    expect(result.current.dirty).toBe(true)
    act(() => result.current.reset())
    expect(result.current.dirty).toBe(false)
    act(() => result.current.onColorChange?.('#f4c4cf'))
    expect(result.current.dirty).toBe(true)
    act(() => result.current.reset())
    act(() => result.current.descriptionDraft.onChange('a fox in a scarf'))
    expect(result.current.dirty).toBe(true)
  })
})
