import { usePreflightCardStatuses } from '@/components/integrations/source-control/source-control-preflight-card-status'
import { useProviderRuntimeSessionGeneration } from '@/runtime/hosts/observations/provider-runtime-context'

export type TaskSourceStatus = 'checking' | 'ready' | 'connect-required' | 'unavailable'

/** GitHub's status as the Integrations card reads it, so both pages judge the same host's answer. */
export function useGitHubTaskSourceStatus(): TaskSourceStatus {
  // A paired server's preflight key carries its session generation, which lives outside the store.
  useProviderRuntimeSessionGeneration()
  const { statuses, unavailable } = usePreflightCardStatuses('gh')
  if (unavailable) {
    return 'unavailable'
  }
  switch (statuses.ghStatus) {
    case 'checking':
      return 'checking'
    case 'connected':
      return 'ready'
    case 'not-installed':
    case 'not-authenticated':
      return 'connect-required'
  }
}
