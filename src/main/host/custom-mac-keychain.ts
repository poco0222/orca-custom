import { app } from 'electron'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import {
  installCustomMacStorage,
  safeStorageWithheldReason,
  SafeStorageWithheldError
} from './safe-storage-availability'

type UnlockResult = 'ready' | 'denied' | 'locked' | 'missing' | 'invalid-seal' | 'failed'
type NativeKeychain = {
  begin(sealed: Buffer, interactive: boolean): UnlockResult | 'pending'
  status(): UnlockResult | 'pending' | 'idle'
  encryptString(text: string): Buffer
  decryptString(cipher: Buffer): string
}

let enabled = false
let active: NativeKeychain | undefined
let pending: Promise<UnlockResult> | undefined

function isNativeKeychain(value: unknown): value is NativeKeychain {
  return (
    typeof value === 'object' &&
    value !== null &&
    'begin' in value &&
    typeof value.begin === 'function' &&
    'status' in value &&
    typeof value.status === 'function' &&
    'encryptString' in value &&
    typeof value.encryptString === 'function' &&
    'decryptString' in value &&
    typeof value.decryptString === 'function'
  )
}

function blocked(): boolean {
  return (
    !enabled ||
    safeStorageWithheldReason() !== null ||
    app.commandLine.hasSwitch('use-mock-keychain')
  )
}

export function enableCustomMacKeychain(): void {
  if (enabled) {
    return
  }
  installCustomMacStorage(() => {
    if (!active || blocked()) {
      throw new SafeStorageWithheldError('Custom Keychain is not ready')
    }
    return active
  })
  enabled = true
}

export function unlockCustomMacKeychain(
  sealed: Buffer,
  options: { interactive: boolean }
): Promise<UnlockResult> {
  if (blocked()) {
    return Promise.resolve('failed')
  }
  if (active) {
    return Promise.resolve('ready')
  }
  pending ??= unlock(sealed, options.interactive).finally(() => {
    pending = undefined
  })
  return pending
}

async function unlock(sealed: Buffer, interactive: boolean): Promise<UnlockResult> {
  try {
    const native: unknown = createRequire(import.meta.url)(
      join(process.resourcesPath, 'orca_keychain.node')
    )
    if (!isNativeKeychain(native)) {
      return 'failed'
    }
    let state: ReturnType<NativeKeychain['status']> = native.begin(sealed, interactive)
    while (state === 'pending') {
      await new Promise<void>((resolve) => setTimeout(resolve, 25).unref())
      state = native.status()
    }
    if (blocked()) {
      return 'failed'
    }
    switch (state) {
      case 'ready':
        active = native
        return 'ready'
      case 'denied':
      case 'locked':
      case 'missing':
      case 'invalid-seal':
        return state
      case 'failed':
      case 'idle':
        return 'failed'
    }
    // The packaged addon can return a state unknown to this build.
    return 'failed'
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'invalid-seal'
      ? 'invalid-seal'
      : 'failed'
  }
}
