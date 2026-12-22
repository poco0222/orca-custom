import type { TaskPageStoreBindingsModel } from './use-task-page-store-bindings'
import { useMemo, useState, useRef, useEffect } from 'react'
import {
  getTaskEligibleRepos,
  normalizeTaskRepoSelection,
  getInitialTaskRepoSelection,
  getTaskProjectPickerGroups
} from '../../../../shared/work-items/task-repo-selection'
import { areStringSetsEqual } from '@/components/task-page/task-page-string-set-equality'
import { buildSelectedReposKey } from '@/components/task-page/task-page-work-item-pagination'
import { getTaskPageRepoSourceContext } from '../../lib/work-items/task-repo-source-context'
export function useTaskPageRepoSelection(model: TaskPageStoreBindingsModel) {
  const { settings, pageData, repos } = model
  const eligibleRepos = useMemo(() => getTaskEligibleRepos(repos), [repos])

  const resolvedInitialSelection = useMemo<ReadonlySet<string>>(
    () =>
      getInitialTaskRepoSelection(
        eligibleRepos,
        pageData.preselectedRepoId,
        settings?.defaultRepoSelection
      ),
    [eligibleRepos, pageData.preselectedRepoId, settings?.defaultRepoSelection]
  )
  const [repoSelection, setRepoSelection] = useState<ReadonlySet<string>>(resolvedInitialSelection)
  const taskPickerGroups = useMemo(
    () => getTaskProjectPickerGroups(eligibleRepos, repoSelection),
    [eligibleRepos, repoSelection]
  )
  const taskPickerRepos = useMemo(
    () => taskPickerGroups.map((group) => group.repo),
    [taskPickerGroups]
  )

  // Prune removed repos while preserving sticky-all and unchanged Set identity to avoid fetch churn.
  const prevTaskPickerCountRef = useRef(taskPickerRepos.length)
  useEffect(() => {
    const prevCount = prevTaskPickerCountRef.current
    prevTaskPickerCountRef.current = taskPickerRepos.length
    const eligibleIds = new Set(eligibleRepos.map((r) => r.id))
    const wasAll = repoSelection.size === prevCount && prevCount > 0
    const pruned = new Set<string>()
    for (const id of repoSelection) {
      if (eligibleIds.has(id)) {
        pruned.add(id)
      }
    }
    if (wasAll) {
      const allNow = new Set(taskPickerRepos.map((repo) => repo.id))
      if (!areStringSetsEqual(allNow, repoSelection)) {
        setRepoSelection(allNow)
      }
      return
    }
    if (pruned.size === 0 && eligibleIds.size === 0) {
      return
    }
    const normalized = normalizeTaskRepoSelection(eligibleRepos, pruned)
    if (!areStringSetsEqual(normalized, repoSelection)) {
      setRepoSelection(normalized)
    }
  }, [eligibleRepos, repoSelection, taskPickerRepos])
  const selectedRepos = useMemo(
    () => eligibleRepos.filter((r) => repoSelection.has(r.id)),
    [eligibleRepos, repoSelection]
  )

  const selectedReposKey = useMemo(
    () => buildSelectedReposKey(selectedRepos, (r) => getTaskPageRepoSourceContext(r, 'github')),
    [selectedRepos]
  )

  return {
    ...model,
    eligibleRepos,
    resolvedInitialSelection,
    repoSelection,
    setRepoSelection,
    taskPickerGroups,
    taskPickerRepos,
    prevTaskPickerCountRef,
    selectedRepos,
    selectedReposKey
  }
}
export type TaskPageRepoSelectionModel = ReturnType<typeof useTaskPageRepoSelection>
