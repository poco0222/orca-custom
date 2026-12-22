import type { TaskPageDetailRoutingModel } from './use-task-page-detail-routing'
import { useEffect } from 'react'
import { resolveGitHubLandingPreset } from '../../../../shared/work-items/task-github-search'
import { getTaskPresetQuery } from '../../../../shared/work-items/task-preset-query'
export function useTaskPageResumeRestoration(model: TaskPageDetailRoutingModel) {
  const {
    settings,
    persistedUIReady,
    taskResumeState,
    resolvedInitialSelection,
    setRepoSelection,
    taskResumeAppliedRef,
    setTaskResumeApplied,
    setGithubMode,
    setTaskSearchInput,
    setAppliedTaskSearch,
    setActiveTaskPreset
  } = model
  useEffect(() => {
    if (taskResumeAppliedRef.current || !persistedUIReady || !settings) {
      return
    }
    setRepoSelection(resolvedInitialSelection)
    const nextGithubMode = taskResumeState?.githubMode ?? 'items'
    setGithubMode(nextGithubMode)
    const preset = taskResumeState?.githubItemsPreset
    if (preset === null) {
      const query = taskResumeState?.githubItemsQuery ?? ''
      setTaskSearchInput(query)
      setAppliedTaskSearch(query)
      setActiveTaskPreset(null)
    } else {
      const presetId = resolveGitHubLandingPreset(preset, settings.defaultTaskViewPreset)
      const query = getTaskPresetQuery(presetId)
      setTaskSearchInput(query)
      setAppliedTaskSearch(query)
      setActiveTaskPreset(presetId)
    }
    // Restore async-hydrated context once so later source/filter choices remain local.
    taskResumeAppliedRef.current = true
    setTaskResumeApplied(true)
  }, [
    persistedUIReady,
    settings,
    resolvedInitialSelection,
    taskResumeState,
    setTaskSearchInput,
    setActiveTaskPreset,
    taskResumeAppliedRef,
    setAppliedTaskSearch,
    setRepoSelection,
    setGithubMode,
    setTaskResumeApplied
  ])
  return model
}
export type TaskPageResumeRestorationModel = ReturnType<typeof useTaskPageResumeRestoration>
