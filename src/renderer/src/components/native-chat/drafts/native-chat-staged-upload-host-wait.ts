// Uploads that failed while their host was down say so, and retry once contact with it returns.
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { readRuntimeHostStatusEntry } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { runtimeHostConnectionStateForEntry } from '@/runtime/hosts/connections/runtime-host-connection-state'
import { subscribeRuntimeHostContactRegained } from '@/runtime/hosts/connections/runtime-host-contact-regained'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { nativeChatHostOutageKind } from '../host-access/native-chat-host-outage-latch'
import type { NativeChatRuntimeSessionAttachmentOwner } from '../attachments/uploads/native-chat-attachment-owner'
import type { NativeChatFailedStagedUpload } from './native-chat-staged-upload-states'

/** "Can't reach <host>", for an upload its host could not take. */
export function nativeChatStagedUploadHostUnreachableNotice(environmentId: string): string {
  return translate(
    'auto.store.slices.runtime.status.runtimeHostUnreachableNamed',
    "Can't reach {{hostName}}",
    {
      hostName: selectExecutionHostDisplayLabel(
        useAppStore.getState(),
        toRuntimeExecutionHostId(environmentId)
      )
    }
  )
}

export function failedNativeChatStagedUpload(
  reason: string,
  scope: string,
  path: string,
  owner: NativeChatRuntimeSessionAttachmentOwner
): NativeChatFailedStagedUpload {
  const { environmentId } = owner
  const state = runtimeHostConnectionStateForEntry(readRuntimeHostStatusEntry(environmentId))
  return nativeChatHostOutageKind(state) === null
    ? { status: 'failed', reason, scope, path, owner }
    : {
        status: 'failed',
        reason: nativeChatStagedUploadHostUnreachableNotice(environmentId),
        scope,
        path,
        owner,
        unreachable: true
      }
}

const regainWatches = new Map<string, () => void>()
// A failure is retried once per regain; a second regain before the retry starts would repeat it.
const retried = new WeakSet<NativeChatFailedStagedUpload>()

/** Keeps one contact-regained watch per host that uploads wait on, retrying them when it fires. */
export function syncNativeChatStagedUploadHostWatches(
  failures: ReadonlySet<NativeChatFailedStagedUpload>,
  retry: (failed: NativeChatFailedStagedUpload) => void
): void {
  const hosts = new Set<string>()
  for (const st of failures) {
    if (st.unreachable && !retried.has(st)) {
      hosts.add(st.owner.environmentId)
    }
  }
  for (const [environmentId, stop] of regainWatches) {
    if (!hosts.has(environmentId)) {
      regainWatches.delete(environmentId)
      stop()
    }
  }
  for (const environmentId of hosts) {
    if (regainWatches.has(environmentId)) {
      continue
    }
    const onRegained = (): void => {
      for (const st of failures) {
        if (st.unreachable && st.owner.environmentId === environmentId && !retried.has(st)) {
          retried.add(st)
          retry(st)
        }
      }
      syncNativeChatStagedUploadHostWatches(failures, retry)
    }
    regainWatches.set(environmentId, subscribeRuntimeHostContactRegained(environmentId, onRegained))
  }
}
