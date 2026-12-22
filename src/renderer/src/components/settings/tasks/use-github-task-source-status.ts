import { getLocalPreflightContext } from '@/runtime/hosts/preflight/local-preflight-context'
import { localPreflightContextKey } from '@/runtime/hosts/preflight/local-preflight-context-key'
import { useProviderRuntimeSessionGeneration } from '@/runtime/hosts/observations/provider-runtime-context'
import type { AppState } from '@/store/types'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'

export type TaskSourceStatus = 'checking' | 'ready' | 'connect-required' | 'unavailable'

/** The key a preflight answer must carry to describe the focused workspace's host. */
function useExpectedPreflightContextKey(): string {
  // A paired server's key carries its session generation, which lives outside the store.
  useProviderRuntimeSessionGeneration()
  return useAppStoreFields(
    [
      'activeRepoId',
      'activeWorkspaceExecutionHostId',
      'activeWorktreeId',
      'folderWorkspaces',
      'projectGroups',
      'projects',
      'repos',
      'restoredRuntimeHostIdByWorkspaceSessionKey',
      'runtimeEnvironmentCatalogHydrated',
      'runtimeEnvironments',
      'settings',
      'worktreesByRepo'
    ],
    (fields) =>
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the fields above are every store field getLocalPreflightContext reads.
      localPreflightContextKey(getLocalPreflightContext(fields as AppState))
  )
}

export function useGitHubTaskSourceStatus(): TaskSourceStatus {
  const preflightStatus = useAppStoreKey('preflightStatus')
  const preflightStatusChecked = useAppStoreKey('preflightStatusChecked')
  const preflightStatusContextKey = useAppStoreKey('preflightStatusContextKey')
  const preflightStatusError = useAppStoreKey('preflightStatusError')
  const preflightStatusLoading = useAppStoreKey('preflightStatusLoading')
  const expectedPreflightContextKey = useExpectedPreflightContextKey()
  if (
    preflightStatusLoading ||
    !preflightStatusChecked ||
    preflightStatusContextKey !== expectedPreflightContextKey
  ) {
    return 'checking'
  }
  // Failed preflight retains stale status; reject it so Task Sources agrees with Integrations.
  if (preflightStatusError !== null) {
    return 'unavailable'
  }
  return preflightStatus?.gh.installed && preflightStatus.gh.authenticated
    ? 'ready'
    : 'connect-required'
}
