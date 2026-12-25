import { safeStorage } from 'electron'

let withheldReason: string | null = null

/** Withhold synchronous safeStorage calls after a probe finds an unreachable keychain, avoiding headless prompt hangs. */
export function withholdSafeStorage(reason: string): void {
  withheldReason ??= reason
}

export function safeStorageWithheldReason(): string | null {
  return withheldReason
}

export class SafeStorageWithheldError extends Error {
  constructor(reason: string) {
    super(`secrets_unavailable: ${reason}`)
    this.name = 'SafeStorageWithheldError'
  }
}

type MacStorage = Pick<typeof safeStorage, 'encryptString' | 'decryptString'>
let customMacStorage: (() => MacStorage) | undefined

export function installCustomMacStorage(provider: () => MacStorage): void {
  if (customMacStorage) {
    throw new Error('Custom Keychain already installed')
  }
  customMacStorage = provider
}

/** `safeStorage` behind the run-wide withhold; use this, never `electron.safeStorage`. */
export const guardedSafeStorage = {
  isEncryptionAvailable(): boolean {
    // Callers may persist plaintext on false. A controlled store must throw until ready.
    if (customMacStorage) {
      customMacStorage()
      return true
    }
    return withheldReason === null && safeStorage.isEncryptionAvailable()
  },
  async isAsyncEncryptionAvailable(): Promise<boolean> {
    if (customMacStorage) {
      return guardedSafeStorage.isEncryptionAvailable()
    }
    if (withheldReason !== null) {
      return false
    }
    return typeof safeStorage.isAsyncEncryptionAvailable === 'function'
      ? await safeStorage.isAsyncEncryptionAvailable()
      : safeStorage.isEncryptionAvailable()
  },
  encryptString(plainText: string): Buffer {
    if (withheldReason !== null) {
      throw new SafeStorageWithheldError(withheldReason)
    }
    return (customMacStorage ? customMacStorage() : safeStorage).encryptString(plainText)
  },
  async encryptStringAsync(plainText: string): Promise<Buffer> {
    if (withheldReason !== null) {
      throw new SafeStorageWithheldError(withheldReason)
    }
    if (customMacStorage) {
      return customMacStorage().encryptString(plainText)
    }
    return typeof safeStorage.encryptStringAsync === 'function'
      ? await safeStorage.encryptStringAsync(plainText)
      : safeStorage.encryptString(plainText)
  },
  decryptString(cipher: Buffer): string {
    if (withheldReason !== null) {
      throw new SafeStorageWithheldError(withheldReason)
    }
    return (customMacStorage ? customMacStorage() : safeStorage).decryptString(cipher)
  },
  async decryptStringAsync(cipher: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }> {
    if (withheldReason !== null) {
      throw new SafeStorageWithheldError(withheldReason)
    }
    if (customMacStorage) {
      return { result: customMacStorage().decryptString(cipher), shouldReEncrypt: false }
    }
    if (typeof safeStorage.decryptStringAsync === 'function') {
      return await safeStorage.decryptStringAsync(cipher)
    }
    return { result: safeStorage.decryptString(cipher), shouldReEncrypt: false }
  }
}
