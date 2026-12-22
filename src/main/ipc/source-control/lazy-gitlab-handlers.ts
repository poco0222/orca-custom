import type { Store } from '../../persistence/loading-store/store'

// Compatibility with older registrars. No channels are installed.
export function registerLazyGitLabHandlers(_store: Store): void {}
