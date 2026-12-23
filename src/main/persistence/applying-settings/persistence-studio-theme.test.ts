import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { getDefaultPersistedState } from '../../../shared/orca-profiles/constants'
import { closeTestStores, createStore, testState, writeDataFile } from '../persistence-test-harness'

beforeEach(() => {
  testState.dir = mkdtempSync(join(tmpdir(), 'orca-studio-theme-'))
})

afterEach(async () => {
  await closeTestStores()
  rmSync(testState.dir, { recursive: true, force: true })
})

it('restores each original app theme independently without losing the other studio palette on restart', async () => {
  const store = createStore()
  const original = {
    pluginAppThemeDark: 'match-terminal',
    pluginAppThemeLight: 'orca:iris'
  } as const
  store.updateSettings(original)
  store.updateSettings({ studioFinish: 'ade', studioDark: 'fjord', studioLight: 'moon' })
  store.updateSettings({ studioDark: null })
  await store.flushPendingOrThrowAsync()
  await closeTestStores()
  expect(createStore().getSettings()).toMatchObject({
    ...original,
    studioFinish: 'ade',
    studioDark: null,
    studioLight: 'moon'
  })
})

it('rejects unknown and wrong-mode palettes both on load and on subsequent writes', () => {
  const defaults = getDefaultPersistedState(testState.dir)
  writeDataFile({
    ...defaults,
    settings: {
      ...defaults.settings,
      studioFinish: 'unknown',
      studioDark: 'moon',
      studioLight: 'unknown'
    }
  })
  const store = createStore()
  expect(store.getSettings().studioFinish).toBeUndefined()
  expect(store.getSettings()).toMatchObject({ studioDark: null, studioLight: null })
  store.updateSettings({ studioFinish: 'glass', studioDark: 'pine', studioLight: 'cashmere' })
  store.updateSettings({ studioLight: 'noir' })
  expect(store.getSettings()).toMatchObject({
    studioFinish: 'glass',
    studioDark: 'pine',
    studioLight: null
  })
})
