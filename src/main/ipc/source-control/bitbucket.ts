import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'

// Compatibility with older registrars. No channels are installed.
export function registerBitbucketHandlers(_ipc: IpcHandleRegistrar): void {}
