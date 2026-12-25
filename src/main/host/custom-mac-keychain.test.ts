import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const fixture = vi.hoisted(() => ({
  mock: false,
  missingAddon: false,
  incomplete: false,
  result: 'denied',
  queries: 0
}))

vi.mock('electron', () => ({
  app: { commandLine: { hasSwitch: () => fixture.mock } },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: () => Buffer.from('electron'),
    decryptString: () => 'electron'
  }
}))

vi.mock('node:module', () => ({
  createRequire: () => () => {
    if (fixture.missingAddon) {
      throw new Error('missing addon')
    }
    if (fixture.incomplete) {
      return { begin: () => 'ready' }
    }
    return {
      begin: (_sealed: Buffer, interactive: boolean) => {
        fixture.queries++
        return interactive ? 'pending' : 'locked'
      },
      status: () => fixture.result,
      encryptString: () => Buffer.from('native'),
      decryptString: () => 'native'
    }
  }
}))

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal('process', Object.assign(Object.create(process), { resourcesPath: '/synthetic' }))
  Object.assign(fixture, {
    mock: false,
    missingAddon: false,
    incomplete: false,
    result: 'denied',
    queries: 0
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const seal = Buffer.from('fixture')

async function setup() {
  const custom = await import('./custom-mac-keychain')
  const { guardedSafeStorage: storage, withholdSafeStorage } =
    await import('./safe-storage-availability')
  const { ElectronSecretStore } = await import('./electron-secret-store')
  const store = new ElectronSecretStore()
  async function expectClosed() {
    expect(() => storage.isEncryptionAvailable()).toThrow('secrets_unavailable')
    await expect(storage.isAsyncEncryptionAvailable()).rejects.toThrow('secrets_unavailable')
    expect(() => storage.encryptString('secret')).toThrow('secrets_unavailable')
    await expect(storage.encryptStringAsync('secret')).rejects.toThrow('secrets_unavailable')
    expect(() => storage.decryptString(seal)).toThrow('secrets_unavailable')
    await expect(storage.decryptStringAsync(seal)).rejects.toThrow('secrets_unavailable')
    expect(() => store.describeSealing()).toThrow('secrets_unavailable')
  }
  return { ...custom, storage, store, expectClosed, withholdSafeStorage }
}

it('keeps Electron defaults until enabled and never signals plaintext fallback while controlled', async () => {
  const { storage, enableCustomMacKeychain, unlockCustomMacKeychain, expectClosed } = await setup()
  expect(storage.isEncryptionAvailable()).toBe(false)
  expect(await storage.isAsyncEncryptionAvailable()).toBe(false)
  expect(await storage.decryptStringAsync(seal)).toEqual({
    result: 'electron',
    shouldReEncrypt: false
  })
  enableCustomMacKeychain()
  await expectClosed()
  fixture.missingAddon = true
  expect(await unlockCustomMacKeychain(seal, { interactive: true })).toBe('failed')
  await expectClosed()
  fixture.missingAddon = false
  fixture.incomplete = true
  expect(await unlockCustomMacKeychain(seal, { interactive: true })).toBe('failed')
  await expectClosed()
  fixture.incomplete = false
  fixture.mock = true
  expect(await unlockCustomMacKeychain(seal, { interactive: true })).toBe('failed')
  expect(fixture.queries).toBe(0)
  await expectClosed()
})

it('shares one attempt, retries denial, and uses the active key for sync and async storage', async () => {
  const {
    storage,
    store,
    enableCustomMacKeychain,
    unlockCustomMacKeychain,
    expectClosed,
    withholdSafeStorage
  } = await setup()
  enableCustomMacKeychain()
  expect(await unlockCustomMacKeychain(seal, { interactive: false })).toBe('locked')
  const attempt = () => unlockCustomMacKeychain(seal, { interactive: true })
  expect(await Promise.all([attempt(), attempt()])).toEqual(['denied', 'denied'])
  await expectClosed()
  fixture.result = 'ready'
  expect(await attempt()).toBe('ready')
  expect(await attempt()).toBe('ready')
  expect(fixture.queries).toBe(3)
  expect(storage.isEncryptionAvailable()).toBe(true)
  expect(await storage.isAsyncEncryptionAvailable()).toBe(true)
  expect(store.describeSealing()).toEqual({ kind: 'os-keychain' })
  expect(storage.encryptString('secret')).toEqual(Buffer.from('native'))
  expect(await storage.encryptStringAsync('secret')).toEqual(Buffer.from('native'))
  expect(storage.decryptString(seal)).toBe('native')
  expect(await storage.decryptStringAsync(seal)).toEqual({
    result: 'native',
    shouldReEncrypt: false
  })
  withholdSafeStorage('blocked')
  await expectClosed()
  expect(await attempt()).toBe('failed')
})

it('cannot publish a key withheld during the asynchronous query', async () => {
  const { enableCustomMacKeychain, unlockCustomMacKeychain, expectClosed, withholdSafeStorage } =
    await setup()
  enableCustomMacKeychain()
  fixture.result = 'ready'
  const attempt = unlockCustomMacKeychain(seal, { interactive: true })
  withholdSafeStorage('blocked')
  expect(await attempt).toBe('failed')
  await expectClosed()
})

it('keeps storage closed for failed, idle and unknown native states', async () => {
  const { enableCustomMacKeychain, unlockCustomMacKeychain, expectClosed } = await setup()
  enableCustomMacKeychain()
  for (const state of ['failed', 'idle', 'unexpected']) {
    fixture.result = state
    expect(await unlockCustomMacKeychain(seal, { interactive: true })).toBe('failed')
    await expectClosed()
  }
})
