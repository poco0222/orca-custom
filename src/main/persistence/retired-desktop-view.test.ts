import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  closeTestStores,
  createStore,
  readPersistedState,
  testState,
  writeDataFile
} from './persistence-test-harness'

vi.mock('electron', () => ({
  app: { getPath: () => testState.dir },
  safeStorage: { isEncryptionAvailable: () => false }
}))

beforeEach(() => {
  testState.dir = mkdtempSync(join(tmpdir(), 'orca-retired-view-'))
})

afterEach(async () => {
  await closeTestStores()
  rmSync(testState.dir, { recursive: true, force: true })
})

it('keeps legacy progress and notification preferences when reopening a retired view', async () => {
  const onboarding = { closedAt: null, checklist: { addedRepo: true } }
  writeDataFile({
    settings: { notifications: { agentTaskComplete: false, customSoundId: 'chime' } },
    onboarding,
    ui: {
      activeView: 'artifacts',
      onboardingSettled: false,
      notificationPermissionRequested: true
    }
  })
  const store = createStore()
  expect(store.getUI().activeView).toBe('terminal')
  await store.flushAsync()
  await closeTestStores()
  expect(readPersistedState().onboarding).toEqual(onboarding)
  const reopened = createStore()
  expect(reopened.getUI().notificationPermissionRequested).toBe(true)
  expect(reopened.getSettings().notifications).toMatchObject({
    agentTaskComplete: false,
    agentNeedsInput: false,
    customSoundId: 'two-tone'
  })
})
