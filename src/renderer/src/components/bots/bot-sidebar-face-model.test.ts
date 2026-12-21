import { describe, expect, it } from 'vitest'
import { botSidebarLiveFaceKeys, botTakesSidebarFace } from './bot-sidebar-face-model'

describe('botTakesSidebarFace', () => {
  it('swaps only a bare or plain mascot picture, never the owner’s own', () => {
    const plain = { avatarColor: null, avatarOutfit: null }
    expect(botTakesSidebarFace({ ...plain, avatar: null })).toBe(true)
    expect(botTakesSidebarFace({ ...plain, avatar: 'mascot:A1' })).toBe(true)
    expect(botTakesSidebarFace({ ...plain, avatar: 'mascot:A1', avatarColor: '#B3DBF4' })).toBe(
      true
    )
    expect(botTakesSidebarFace({ ...plain, avatar: 'upload:v3' })).toBe(false)
    expect(botTakesSidebarFace({ ...plain, avatar: '🦊' })).toBe(false)
    expect(botTakesSidebarFace({ ...plain, avatar: 'mascot:A1', avatarColor: '#c9b8e8' })).toBe(
      false
    )
    expect(botTakesSidebarFace({ ...plain, avatar: 'mascot:A1', avatarOutfit: 'tie' })).toBe(false)
    expect(botTakesSidebarFace({ ...plain, avatar: null, avatarOutfit: 'tie' })).toBe(false)
  })
})

describe('botSidebarLiveFaceKeys', () => {
  it('moves signalling bots shown here; quiet, down-host and popped-out ones hold still', () => {
    const live = botSidebarLiveFaceKeys(
      [
        { bot: { hostId: 'local', id: 'a' }, sortSignal: 'working' },
        { bot: { hostId: 'local', id: 'b' }, sortSignal: null },
        { bot: { hostId: 'local', id: 'c' }, sortSignal: 'unread' },
        { bot: { hostId: 'ssh:x', id: 'a' }, sortSignal: 'attention' }
      ],
      new Set(['local/c'])
    )
    expect([...live]).toEqual(['local/a', 'ssh:x/a'])
  })
})
