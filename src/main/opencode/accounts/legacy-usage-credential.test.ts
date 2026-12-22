import { expect, it } from 'vitest'
import { fixture } from '../../persistence/loading-store/profile-writing/profile-state-delayed-authority-fixture'

it('retains the sealed OpenCode key until an explicit local clear commits', async () => {
  const { store, readState } = await fixture('synthetic-sealed-key')
  expect(store.hasLegacyOpenCodeGoApiKey()).toBe(true)
  expect(readState().settings.opencodeGoApiKey).toBe('synthetic-sealed-key')
  await store.clearLegacyOpenCodeGoApiKey()
  expect(store.hasLegacyOpenCodeGoApiKey()).toBe(false)
  expect(readState().settings).not.toHaveProperty('opencodeGoApiKey')
})

it('allows an unchanged settings snapshot and a clear, but refuses replacing or adding the retired cookie', async () => {
  const { store, readState } = await fixture()
  const previous = store.getSettings()
  expect(previous.opencodeSessionCookie).toBe('fixture-secret')
  expect(store.hasOpenCodeSessionCookie()).toBe(true)
  await store.updateSettingsAndFlush({ ...previous, showMenuBarIcon: !previous.showMenuBarIcon })
  expect(store.getSettings().showMenuBarIcon).toBe(!previous.showMenuBarIcon)
  expect(() => store.updateSettings({ opencodeSessionCookie: 'auth=replacement' })).toThrow(
    'unavailable'
  )
  expect(store.getSettings().opencodeSessionCookie).toBe('fixture-secret')
  await store.updateSettingsAndFlush({ opencodeSessionCookie: '' })
  expect(readState().settings.opencodeSessionCookie).toBe('')
  expect(store.hasOpenCodeSessionCookie()).toBe(false)
  await expect(store.updateSettingsAndFlush({ opencodeSessionCookie: 'auth=new' })).rejects.toThrow(
    'unavailable'
  )
  expect(store.getSettings().opencodeSessionCookie).toBe('')
})

it('preserves an unreadable cookie on settings replay until a targeted clear', async () => {
  const { store, readState } = await fixture(undefined, {
    opencodeSessionCookie: 'opaque-test-blob'
  })
  expect(store.getSettings().opencodeSessionCookie).toBe('')
  await store.updateSettingsAndFlush({ ...store.getSettings(), showMenuBarIcon: true })
  expect(readState().settings.opencodeSessionCookie).toBe('opaque-test-blob')
  expect(store.hasOpenCodeSessionCookie()).toBe(true)
  await store.updateSettingsAndFlush({ opencodeSessionCookie: '' })
  expect(readState().settings.opencodeSessionCookie).toBe('')
  expect(store.hasOpenCodeSessionCookie()).toBe(false)
})
