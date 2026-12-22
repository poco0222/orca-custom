import type { TaskPageGitHubIssueDraftModel } from './github/issue-creation/use-task-page-github-issue-draft'
import { useCallback } from 'react'
import { useAppStore } from '@/store'
export function useTaskPageDetailRouting(model: TaskPageGitHubIssueDraftModel) {
  const { setDialogWorkItem } = model
  const closeTaskDetailPage = useCallback(() => {
    const state = useAppStore.getState()
    const currentEntry = state.worktreeNavHistory[state.worktreeNavHistoryIndex]
    if (
      typeof currentEntry === 'object' &&
      currentEntry.kind === 'task-detail' &&
      state.worktreeNavHistoryIndex > 0
    ) {
      state.goBackWorktree()
      return
    }
    setDialogWorkItem(null)
    useAppStore.setState((s) => ({
      taskPageData: {
        ...s.taskPageData,
        openGitHubWorkItem: undefined,
        openGitHubSourceContext: undefined,
        openGitHubInitialTab: undefined
      }
    }))
  }, [setDialogWorkItem])
  return { ...model, closeTaskDetailPage }
}
export type TaskPageDetailRoutingModel = ReturnType<typeof useTaskPageDetailRouting>
