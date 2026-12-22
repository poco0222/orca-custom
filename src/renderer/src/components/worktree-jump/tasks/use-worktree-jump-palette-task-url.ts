import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { getNewWorkspaceDialogEligibleRepos } from '../../../../../shared/new-workspace/new-workspace-dialog-repo'
import { normalizeDefaultWorktreeHostId } from '../../../../../shared/execution-host/default-worktree-host'
import { buildExecutionHostRegistry } from '../../../../../shared/execution-host/execution-host-registry'
import { indexExecutionHostsById } from '../../../../../shared/execution-host/managed-orcad-execution-host'
import { executionHostRouteId } from '../../../../../shared/remote-runtime/relay/relayed-wsl-direct-copies'
import { resolveComposerActiveRepoId } from '@/lib/workspace/creation/new-workspace-composer-repo'
import { resolveWorkspaceCreationTarget } from '@/lib/workspace/creation/project-host-workspace-target'
import { lookupCmdJGitHubUrlWorkItem } from '@/lib/workspace/search/palette/cmd-j-github-url-lookup'
import {
  withResolvedCmdJGitHubPreview,
  type CmdJTaskSourceUrl,
  getCmdJTaskUrlCreatePreview
} from '@/lib/workspace/search/worktrees/worktree-palette-task-url-match'
import type { GitHubWorkItem } from '../../../../../shared/github/work-items/work-item-types'

import {
  type TaskSourceContext,
  buildTaskSourceContextFromRepo
} from '../../../../../shared/work-items/task-source-context'
import type { WorktreePaletteRequestGuard } from '@/lib/workspace/search/worktrees/worktree-palette-create-action'

export type CmdJGitHubWorkItemPreview = {
  query: string
  item: GitHubWorkItem | null
  loading: boolean
  initialRepoId: string | null
  sourceContext: TaskSourceContext | null
}

/** The target New workspace would default to, used to scope task-link lookups to the same checkout. */
function getComposerDefaultWorkspaceTarget(state: ReturnType<typeof useAppStore.getState>) {
  const eligibleRepos = getNewWorkspaceDialogEligibleRepos(state.repos)
  const activeRepoId = resolveComposerActiveRepoId(
    state.repos,
    eligibleRepos,
    state.activeRepoId,
    state.runtimeEnvironments
  )
  const hostOptions = buildExecutionHostRegistry({
    repos: state.repos,
    settings: state.settings,
    hostSource: 'configured-only',
    sshTargetLabels: state.sshTargetLabels,
    sshConnectionStates: state.sshConnectionStates,
    runtimeEnvironments: state.runtimeEnvironments,
    runtimeStatusByEnvironmentId: readRuntimeStatuses()
  })
  const actionableHostIds = new Set(hostOptions.map((host) => host.id))
  const rawDefaultHostId = normalizeDefaultWorktreeHostId(state.settings?.defaultWorktreeHostId)
  const preferredHostId = rawDefaultHostId
    ? executionHostRouteId(indexExecutionHostsById(hostOptions), rawDefaultHostId)
    : null
  const resolution = resolveWorkspaceCreationTarget({
    eligibleRepos,
    projects: state.projects,
    projectHostSetups: state.projectHostSetups,
    activeRepoId,
    preferredHostId,
    activeHostId: state.activeWorkspaceExecutionHostId,
    focusedHostScope: state.workspaceHostScope,
    actionableHostIds
  })
  return resolution.status === 'ready' ? resolution.target : null
}

export function useWorktreeJumpPaletteTaskUrl({
  visible,
  createWorktreeName,
  taskSourceUrl,
  createLookupGuard
}: {
  visible: boolean
  createWorktreeName: string
  taskSourceUrl: CmdJTaskSourceUrl | null
  createLookupGuard: WorktreePaletteRequestGuard
}) {
  const t = useTranslate()
  const githubUrlLink = taskSourceUrl?.provider === 'github' ? taskSourceUrl.link : null
  const parsedTaskUrlCreatePreview = useMemo(
    () => (taskSourceUrl ? getCmdJTaskUrlCreatePreview(taskSourceUrl, t) : null),
    [taskSourceUrl, t]
  )
  const [githubWorkItemPreview, setGithubWorkItemPreview] =
    useState<CmdJGitHubWorkItemPreview | null>(null)
  const githubLookupRef = useRef<{
    query: string
    promise: Promise<CmdJGitHubWorkItemPreview>
  } | null>(null)
  const githubGenerationRef = useRef(0)

  useLayoutEffect(() => {
    const generation = ++githubGenerationRef.current
    githubLookupRef.current = null
    if (!visible || !githubUrlLink) {
      setGithubWorkItemPreview(null)
      return
    }
    const state = useAppStore.getState()
    const target = getComposerDefaultWorkspaceTarget(state)
    const sourceContext = target
      ? buildTaskSourceContextFromRepo({
          provider: 'github',
          projectId: target.projectId,
          repo: target.repo,
          projectHostSetupId: target.projectHostSetupId
        })
      : null
    const pending: CmdJGitHubWorkItemPreview = {
      query: createWorktreeName,
      item: null,
      loading: true,
      initialRepoId: target?.repoId ?? null,
      sourceContext
    }
    setGithubWorkItemPreview(pending)
    const promise = lookupCmdJGitHubUrlWorkItem({
      link: githubUrlLink,
      repo: target?.repo ?? null,
      sourceContext
    })
      .catch(() => null)
      .then((item): CmdJGitHubWorkItemPreview => ({ ...pending, item, loading: false }))
    githubLookupRef.current = { query: createWorktreeName, promise }
    void promise.then((preview) => {
      if (githubGenerationRef.current === generation) {
        setGithubWorkItemPreview(preview)
      }
    })
    return () => {
      if (githubGenerationRef.current === generation) {
        githubGenerationRef.current += 1
      }
    }
  }, [createWorktreeName, githubUrlLink, visible])

  const currentGitHubWorkItemPreview =
    githubWorkItemPreview?.query === createWorktreeName ? githubWorkItemPreview : null
  const taskUrlCreatePreview = useMemo(() => {
    if (!parsedTaskUrlCreatePreview) {
      return null
    }
    return withResolvedCmdJGitHubPreview(
      parsedTaskUrlCreatePreview,
      currentGitHubWorkItemPreview?.item?.title ?? null,
      currentGitHubWorkItemPreview?.loading === true
    )
  }, [currentGitHubWorkItemPreview, parsedTaskUrlCreatePreview])
  return {
    githubUrlLink,
    taskUrlCreatePreview,
    currentGitHubWorkItemPreview,
    githubLookupRef,
    createLookupGuard
  }
}

export type WorktreeJumpPaletteTaskUrl = ReturnType<typeof useWorktreeJumpPaletteTaskUrl>
