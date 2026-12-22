import type { RuntimeStore } from '../../../runtime/construction/runtime-store-contract'
import { getWslDiscoveryRevision } from '../../../wsl/discovery/wsl-discovery-change'
import { getCachedWslHome } from '../../../wsl/discovery/wsl-home-cache'

const ALLOWED_ROOT_DOMAINS = new Set([
  'repos',
  'projects',
  'projectGroups',
  'folderWorkspaces',
  'settings'
])

export type CachedAllowedRoots = {
  revision: number
  settings: ReturnType<RuntimeStore['getSettings']>
  platform: NodeJS.Platform
  cwd: string
  wslRevision: number
  wslHomes: readonly (readonly [string, string])[]
  roots: readonly string[]
}

export type AllowedRootsStoreCache = {
  revision: number
  cached: CachedAllowedRoots | null
}

const allowedRootsCacheByStore = new WeakMap<RuntimeStore, AllowedRootsStoreCache>()

/** WeakMap-keyed cache entry subscribed to store writes; null for test doubles without `onStateWritten`. */
export function getStoreAllowedRootsCache(store: RuntimeStore): AllowedRootsStoreCache | null {
  if (typeof store.onStateWritten !== 'function') {
    return null
  }
  let entry = allowedRootsCacheByStore.get(store)
  if (!entry) {
    entry = { revision: 0, cached: null }
    allowedRootsCacheByStore.set(store, entry)
    const state = entry
    store.onStateWritten((dirtyDomains, options) => {
      if (
        dirtyDomains === undefined ||
        dirtyDomains.some(
          (domain) =>
            ALLOWED_ROOT_DOMAINS.has(domain) ||
            (domain === 'worktreeMeta' && !options?.preservesTaskFolderRoots)
        )
      ) {
        state.revision += 1
        state.cached = null
      }
    }, 'cache-invalidation')
  }
  return entry
}

export function readValidCachedAllowedRoots(
  cache: AllowedRootsStoreCache | null,
  settings: ReturnType<RuntimeStore['getSettings']>,
  platform: NodeJS.Platform,
  cwd: string,
  wslRevision: number
): readonly string[] | null {
  const cached = cache?.cached
  if (
    !cache ||
    !cached ||
    cached.revision !== cache.revision ||
    cached.settings !== settings ||
    cached.platform !== platform ||
    cached.cwd !== cwd ||
    cached.wslRevision !== wslRevision ||
    !cached.wslHomes.every(([distro, home]) => getCachedWslHome(distro) === home)
  ) {
    return null
  }
  return cached.roots
}

export function validateAndCacheAllowedRoots(
  cache: AllowedRootsStoreCache | null,
  store: RuntimeStore,
  snapshot: {
    startRevision: number
    settings: ReturnType<RuntimeStore['getSettings']>
    platform: NodeJS.Platform
    cwd: string
    wslRevision: number
    wslHomes: ReadonlyMap<string, string>
    roots: readonly string[]
  },
  cacheable: boolean
): boolean {
  // A failed settings flush can restore the previous directory without a write notification.
  const currentSettings = store.getSettings()
  if (
    (cache
      ? cache.revision !== snapshot.startRevision || currentSettings !== snapshot.settings
      : currentSettings.workspaceDir !== snapshot.settings.workspaceDir ||
        currentSettings.nestWorkspaces !== snapshot.settings.nestWorkspaces) ||
    process.platform !== snapshot.platform ||
    process.cwd() !== snapshot.cwd ||
    getWslDiscoveryRevision() !== snapshot.wslRevision
  ) {
    return false
  }
  for (const [distro, home] of snapshot.wslHomes) {
    if (getCachedWslHome(distro) !== home) {
      return false
    }
  }
  if (!cache || !cacheable) {
    return true
  }
  cache.cached = {
    revision: snapshot.startRevision,
    settings: snapshot.settings,
    platform: snapshot.platform,
    cwd: snapshot.cwd,
    wslRevision: snapshot.wslRevision,
    wslHomes: Array.from(snapshot.wslHomes.entries()),
    roots: snapshot.roots
  }
  return true
}
