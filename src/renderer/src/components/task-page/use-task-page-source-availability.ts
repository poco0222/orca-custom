import type { TaskPageRuntimeHostsModel } from './use-task-page-runtime-hosts'
import { useCallback, useMemo } from 'react'
import { useAppStore } from '@/store/index'
import type { Repo } from '../../../../shared/repository/repo-types'
import { getTaskPageRepoSourceContext } from '../../lib/work-items/task-repo-source-context'
import { getTaskSourceHostAvailabilityForHost } from './task-page-source-context'
import type { TaskSourceHostAvailability } from './source-selection/task-source-context-summary'
import { getGitHubSourceAvailability } from '@/components/task-page/source-selection/task-source-provider-availability'
import {
  getSettingsFocusedExecutionHostId,
  parseExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { isRuntimeHostKnownUnreachable } from '@/runtime/hosts/connections/runtime-host-connection-state'
import { useTaskPageSourceSummary } from './use-task-page-source-summary'
export type TaskPageSourceAvailabilityPreludeModel = ReturnType<
  typeof useTaskPageSourceAvailabilityPrelude
>
export function useTaskPageSourceAvailabilityPrelude(model: TaskPageRuntimeHostsModel) {
  const {
    settings,
    preflightStatus,
    preflightStatusChecked,
    preflightStatusCurrent,
    preflightDescribesDesktop,
    runtimePreflightStatusByHostId,
    taskSourceRepoContexts,
    hostRegistryById,
    runtimeStatusByEnvironmentId
  } = model
  const getTaskPickerRepoHostLabel = useCallback(
    (repo: Repo): string | null => {
      const context = getTaskPageRepoSourceContext(repo, 'github')
      const hostId = context?.hostId ?? repo.executionHostId ?? 'local'
      return hostRegistryById.get(hostId)?.label ?? null
    },
    [hostRegistryById]
  )
  const taskSourceHostAvailability = useMemo<TaskSourceHostAvailability[]>(() => {
    return [
      ...taskSourceRepoContexts.flatMap((context) => {
        const host = hostRegistryById.get(context.hostId)
        const availability = getTaskSourceHostAvailabilityForHost(host, context.hostId)
        return availability ? [availability] : []
      }),
      ...getGitHubSourceAvailability({
        contexts: taskSourceRepoContexts,
        preflightStatus,
        preflightReady:
          preflightStatusCurrent && preflightStatusChecked && preflightDescribesDesktop,
        runtimePreflightStatusByHostId
      })
    ]
  }, [
    hostRegistryById,
    preflightStatus,
    preflightStatusChecked,
    preflightStatusCurrent,
    preflightDescribesDesktop,
    runtimePreflightStatusByHostId,
    taskSourceRepoContexts
  ])
  // Lists skip these hosts instead of waiting out their connect bound; the key re-runs them when one returns.
  const unreachableTaskSourceHostIds = useMemo(
    () =>
      new Set(
        taskSourceRepoContexts.flatMap((context) => {
          const host = parseExecutionHostId(context.hostId)
          return host?.kind === 'runtime' &&
            isRuntimeHostKnownUnreachable(
              runtimeStatusByEnvironmentId.get(host.environmentId)?.snapshot
            )
            ? [context.hostId]
            : []
        })
      ),
    [runtimeStatusByEnvironmentId, taskSourceRepoContexts]
  )
  const unreachableTaskSourceHostKey = [...unreachableTaskSourceHostIds].sort().join('|')
  // The request a skipped host would have made was the dial that notices it came back; one status check stands in.
  // `force` for a user's Refresh or Retry, which must not wait out a failed host's backoff.
  const recheckUnreachableTaskSourceHosts = useCallback(
    (options?: { force?: true }) => {
      for (const hostId of unreachableTaskSourceHostIds) {
        const host = parseExecutionHostId(hostId)
        if (host?.kind === 'runtime') {
          void useAppStore
            .getState()
            .refreshRuntimeEnvironmentStatus(host.environmentId, undefined, options)
        }
      }
    },
    [unreachableTaskSourceHostIds]
  )
  const accountBackedTaskSourceHostId = useMemo(
    () => getSettingsFocusedExecutionHostId(settings),
    [settings]
  )
  return {
    ...model,
    getTaskPickerRepoHostLabel,
    taskSourceHostAvailability,
    unreachableTaskSourceHostIds,
    unreachableTaskSourceHostKey,
    recheckUnreachableTaskSourceHosts,
    accountBackedTaskSourceHostId
  }
}
export function useTaskPageSourceAvailability(model: TaskPageRuntimeHostsModel) {
  const preludeModel = useTaskPageSourceAvailabilityPrelude(model)
  return useTaskPageSourceSummary(preludeModel)
}
export type TaskPageSourceAvailabilityModel = ReturnType<typeof useTaskPageSourceAvailability>
