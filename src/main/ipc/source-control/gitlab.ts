import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import type { Store } from '../../persistence/loading-store/store'

// Compatibility with older registrars. No channels are installed.
export function registerGitLabHandlers(_store: Store, _ipc: IpcHandleRegistrar): void {}
