// What runs around a server pairing's removal: just before a person removes it, while it still holds
// its credential, and after any path has removed it from the store.
type RemovalHook = (environmentId: string) => Promise<void> | void
type OnRemoved = (environmentId: string) => void

type BeforeRemoval = (
  environmentId: string,
  onFailure: (resume: () => void) => void
) => Promise<void> | void

let beforeRemoval: BeforeRemoval | null = null
let afterRemoval: RemovalHook | null = null
const removedListeners = new Set<OnRemoved>()

export function setBeforeRuntimeEnvironmentRemoval(hook: BeforeRemoval | null): void {
  beforeRemoval = hook
}

/** Every removal path runs this once the store no longer holds the server. */
export function setAfterRuntimeEnvironmentRemoval(hook: RemovalHook | null): void {
  afterRemoval = hook
}

/** Subscribe to paired-server removals so caches release removed environment entries in O(1). */
export function onRuntimeEnvironmentRemoved(listener: OnRemoved): () => void {
  removedListeners.add(listener)
  return () => {
    removedListeners.delete(listener)
  }
}

export function notifyRuntimeEnvironmentRemoved(environmentId: string): void {
  for (const listener of removedListeners) {
    try {
      listener(environmentId)
    } catch (error) {
      console.warn('[runtime-environments] Removal listener failed:', error)
    }
  }
}

/** Preparation is best effort. Only a failed store operation resumes the departed listener. */
export async function removeWithRuntimeEnvironmentHooks<T>(
  environmentId: string,
  remove: () => Promise<T>
): Promise<T> {
  let resume: (() => void) | undefined
  try {
    await beforeRemoval?.(environmentId, (callback) => {
      resume = callback
    })
  } catch (error) {
    console.warn('[runtime-environments] Work before removing a server pairing failed:', error)
  }
  try {
    return await remove()
  } catch (error) {
    resume?.()
    throw error
  }
}

/** A failure is logged, never thrown: the removal is already done. */
export async function runAfterRuntimeEnvironmentRemoval(environmentId: string): Promise<void> {
  try {
    await afterRemoval?.(environmentId)
  } catch (error) {
    console.warn('[runtime-environments] Work after removing a server pairing failed:', error)
  }
}
