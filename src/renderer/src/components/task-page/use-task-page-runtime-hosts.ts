import { useTranslate } from '@/i18n/use-translate'
import { translateHostDisplayLabel } from '@/runtime/hosts/display/execution-host-label'
import type { TaskPageRepoSelectionModel } from './use-task-page-repo-selection'
import { resolveGitHubLandingPreset } from '../../../../shared/work-items/task-github-search'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { getTaskPresetQuery } from '../../../../shared/work-items/task-preset-query'
import { useState, useRef, useEffect, useMemo, useCallback } from 'react'
import type { TaskSourceContext } from '../../../../shared/work-items/task-source-context'
import type { RuntimeProviderPreflightStatus } from '@/components/task-page/source-selection/task-source-provider-availability'
import { buildExecutionHostRegistry } from '../../../../shared/execution-host/execution-host-registry'
import { getHostDisplayLabelOverrides } from '../../../../shared/execution-host/host-setting-overrides'
import { parseExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { TASK_SOURCE_CONTEXT_RUNTIME_CAPABILITY } from '../../../../shared/work-items/task-source-runtime-capabilities'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { PreflightStatus } from '../../../../preload/api/preflight/preflight-api'
import { getTaskPageRepoSourceContext } from '../../lib/work-items/task-repo-source-context'
export function useTaskPageRuntimeHosts(model: TaskPageRepoSelectionModel) {
  const t = useTranslate()
  const {
    settings,
    repos,
    sshConnectionStates,
    sshTargetLabels,
    runtimeEnvironments,
    runtimeStatusByEnvironmentId,
    selectedRepos
  } = model
  // Seed preset/query synchronously to avoid a throwaway initial empty-query request.
  const savedGithubPreset = useAppStoreKey(
    'taskResumeState',
    (taskResumeState) => taskResumeState?.githubItemsPreset
  )
  const defaultTaskViewPreset = resolveGitHubLandingPreset(
    savedGithubPreset,
    settings?.defaultTaskViewPreset
  )
  const initialTaskQuery = getTaskPresetQuery(defaultTaskViewPreset)
  // Why: GitHub is the only task source; saved or linked GitLab, Linear and Jira sources open its list.
  const taskSource = 'github' as const
  const runtimePreflightMountedRef = useRef(true)
  const runtimePreflightRequestedHostIdsRef = useRef<Set<TaskSourceContext['hostId']>>(new Set())
  const [runtimePreflightStatusByHostId, setRuntimePreflightStatusByHostId] = useState<
    ReadonlyMap<TaskSourceContext['hostId'], RuntimeProviderPreflightStatus>
  >(() => new Map())
  useEffect(() => {
    runtimePreflightMountedRef.current = true
    return () => {
      runtimePreflightMountedRef.current = false
    }
  }, [])
  const taskSourceRepoContexts = useMemo(
    () =>
      selectedRepos
        .map((repo) => getTaskPageRepoSourceContext(repo, 'github'))
        .filter((context): context is TaskSourceContext => context !== null),
    [selectedRepos]
  )
  const hostRegistryById = useMemo(
    () =>
      new Map(
        buildExecutionHostRegistry({
          repos,
          settings,
          sshTargetLabels,
          sshConnectionStates,
          runtimeEnvironments,
          runtimeStatusByEnvironmentId,
          hostLabelOverrides: getHostDisplayLabelOverrides(settings)
        }).map((host) => [host.id, host])
      ),
    [
      repos,
      settings,
      sshConnectionStates,
      sshTargetLabels,
      runtimeEnvironments,
      runtimeStatusByEnvironmentId
    ]
  )
  const hostLabelById = useMemo(
    () =>
      new Map(
        [...hostRegistryById].map(([hostId, host]) => [hostId, translateHostDisplayLabel(host, t)])
      ),
    [hostRegistryById, t]
  )
  const runtimeTaskSourceHostIds = useMemo(() => {
    const hostIds = new Set<TaskSourceContext['hostId']>()
    for (const context of taskSourceRepoContexts) {
      const parsed = parseExecutionHostId(context.hostId)
      if (parsed?.kind !== 'runtime') {
        continue
      }
      const host = hostRegistryById.get(context.hostId)
      if (
        host?.kind !== 'runtime' ||
        host.health !== 'available' ||
        !host.capabilities?.includes(TASK_SOURCE_CONTEXT_RUNTIME_CAPABILITY)
      ) {
        continue
      }
      hostIds.add(parsed.id)
    }
    return [...hostIds].sort()
  }, [hostRegistryById, taskSourceRepoContexts])
  const checkRuntimePreflight = useCallback(
    async (hostId: TaskSourceContext['hostId'], retry = false): Promise<void> => {
      const parsed = parseExecutionHostId(hostId)
      if (parsed?.kind !== 'runtime') {
        return
      }
      // Each runtime owns its gh install and auth state.
      const status = await callRuntimeRpc<PreflightStatus>(
        { kind: 'environment', environmentId: parsed.environmentId },
        'preflight.check',
        undefined,
        { timeoutMs: 15_000, background: retry }
      ).catch(() => null)
      if (runtimePreflightMountedRef.current && (status || !retry)) {
        setRuntimePreflightStatusByHostId((current) =>
          new Map(current).set(hostId, { checked: true, status })
        )
      }
    },
    []
  )
  const retryRuntimePreflight = (hostId: TaskSourceContext['hostId']): Promise<void> =>
    checkRuntimePreflight(hostId, true)
  useEffect(() => {
    const unrequestedHostIds = runtimeTaskSourceHostIds.filter(
      (hostId) => !runtimePreflightRequestedHostIdsRef.current.has(hostId)
    )
    if (unrequestedHostIds.length === 0) {
      return
    }
    setRuntimePreflightStatusByHostId((current) => {
      const next = new Map(current)
      for (const hostId of unrequestedHostIds) {
        next.set(hostId, {
          checked: false,
          status: null
        })
      }
      return next
    })
    for (const hostId of unrequestedHostIds) {
      runtimePreflightRequestedHostIdsRef.current.add(hostId)
      void checkRuntimePreflight(hostId)
    }
  }, [checkRuntimePreflight, runtimeTaskSourceHostIds])
  return {
    ...model,
    defaultTaskViewPreset,
    initialTaskQuery,
    taskSource,
    runtimePreflightMountedRef,
    runtimePreflightRequestedHostIdsRef,
    runtimePreflightStatusByHostId,
    setRuntimePreflightStatusByHostId,
    taskSourceRepoContexts,
    hostRegistryById,
    hostLabelById,
    runtimeTaskSourceHostIds,
    retryRuntimePreflight
  }
}
export type TaskPageRuntimeHostsModel = ReturnType<typeof useTaskPageRuntimeHosts>
