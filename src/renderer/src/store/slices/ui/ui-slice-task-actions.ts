import { isMainWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { routeAppViewToMainWindow } from '@/lib/workspace/ownership/route-app-view-to-main-window'
import type { UISlice, UISliceGet, UISliceSet } from './ui-slice-contract'
import { findPrevLiveNonTaskStackHistoryIndex } from './workspace-navigation-history'
import {
  CROSS_REPO_DISPLAY_LIMIT,
  getTaskPagePerRepoLimit,
  PER_REPO_FETCH_LIMIT
} from '../../../../../shared/work-items/work-item-pagination'
import {
  getInitialTaskRepoSelection,
  getTaskEligibleRepos
} from '../../../../../shared/work-items/task-repo-selection'
import { stripRepoQualifiers } from '../../../../../shared/work-items/task-query'
import { getTaskPageRepoSourceContext } from '@/lib/work-items/task-repo-source-context'
import { getGitHubLandingQuery } from '../../../../../shared/work-items/task-github-search'

export function createUiTaskActions(set: UISliceSet, get: UISliceGet): Partial<UISlice> {
  return {
    activeView: 'terminal',
    previousViewBeforeTasks: 'terminal',
    previousViewBeforeSettings: 'terminal',
    previousViewBeforeActivity: 'terminal',
    previousViewBeforeAutomations: 'terminal',
    previousViewBeforeSpace: 'terminal',
    previousViewBeforeSkills: 'terminal',
    pendingSkillShareId: null,
    previousViewBeforePlugins: 'terminal',
    setActiveView: (view) => set({ activeView: view }),
    taskPageData: {},
    taskResumeState: undefined,
    taskListPosition: null,
    githubTaskDrawerWorkItem: null,
    newWorkspaceDraft: null,
    openTaskPage: (data = {}, options = {}) => {
      if (!isMainWindow()) {
        routeAppViewToMainWindow({ view: 'tasks' })
        return
      }
      if (options.recordTasksInteraction !== false) {
        get().recordFeatureInteraction?.('tasks')
      }
      if (data.openGitHubWorkItem) {
        get().recordFeatureInteraction?.('github-tasks')
      }
      // Why: record a Tasks visit in shared back/forward history.
      const detailEntry = data.openGitHubWorkItem
        ? ({
            kind: 'task-detail',
            source: 'github',
            workItem: data.openGitHubWorkItem,
            sourceContext: data.openGitHubSourceContext,
            initialTab: data.openGitHubInitialTab
          } as const)
        : null
      const currentEntry = get().worktreeNavHistory[get().worktreeNavHistoryIndex]
      const currentIsTaskStack =
        currentEntry === 'tasks' ||
        (typeof currentEntry === 'object' && currentEntry.kind === 'task-detail')
      if (!detailEntry || !currentIsTaskStack) {
        get().recordViewVisit('tasks')
      }
      if (detailEntry) {
        get().recordViewVisit(detailEntry)
      }
      set((state) => ({
        activeView: 'tasks',
        previousViewBeforeTasks:
          state.activeView === 'tasks' ? state.previousViewBeforeTasks : state.activeView,
        taskPageData: data
      }))
      // Warm work-item SWR cache during first render so the page effect joins it (~300–800ms saved).
      const state = get()
      const resolvedMode = state.taskResumeState?.githubMode ?? 'items'
      if (resolvedMode === 'items') {
        const eligibleRepos = getTaskEligibleRepos(state.repos)
        const selection = getInitialTaskRepoSelection(
          eligibleRepos,
          data.preselectedRepoId,
          state.settings?.defaultRepoSelection
        )
        const selectedRepos = eligibleRepos.filter((repo) => selection.has(repo.id))
        const query = stripRepoQualifiers(
          getGitHubLandingQuery(state.taskResumeState, state.settings?.defaultTaskViewPreset)
        )
        const limit = getTaskPagePerRepoLimit(
          selectedRepos.length,
          PER_REPO_FETCH_LIMIT,
          CROSS_REPO_DISPLAY_LIMIT
        )
        const requests = selectedRepos.map((repo) => ({
          repo,
          sourceContext: getTaskPageRepoSourceContext(repo, 'github')
        }))
        // Why: the page force-probes every repo when any has cached rows, so a plain prefetch would only delay that probe.
        const pageProbesCache = requests.some(
          ({ repo, sourceContext }) =>
            state.getCachedWorkItems(repo.id, limit, query, repo.path, sourceContext) !== null
        )
        if (!pageProbesCache) {
          for (const { repo, sourceContext } of requests) {
            state.prefetchWorkItems(repo.id, repo.path, limit, query, {
              sourceContext,
              wakeWslDistro: selectedRepos.length === 1
            })
          }
        }
      }
    },
    setTaskResumeState: (updates) =>
      set((s) => {
        const next = { ...s.taskResumeState, ...updates }
        window.api.ui.set({ taskResumeState: next }).catch(console.error)
        return { taskResumeState: next }
      }),
    setTaskListPosition: (taskListPosition) => set({ taskListPosition }),
    setGithubTaskDrawerWorkItem: (item) => set({ githubTaskDrawerWorkItem: item }),
    closeTaskPage: () =>
      set((state) => {
        // Leaving Tasks must rewind its parked history entry or Back/Forward does nothing; retain index zero if alone.
        const currentEntry = state.worktreeNavHistory[state.worktreeNavHistoryIndex]
        let nextHistoryIndex = state.worktreeNavHistoryIndex
        if (
          currentEntry === 'tasks' ||
          (typeof currentEntry === 'object' && currentEntry.kind === 'task-detail')
        ) {
          const prev = findPrevLiveNonTaskStackHistoryIndex(state)
          if (prev !== null) {
            nextHistoryIndex = prev
          } else if (typeof currentEntry === 'object' && state.worktreeNavHistory[0] === 'tasks') {
            nextHistoryIndex = 0
          }
        }
        return {
          activeView: state.previousViewBeforeTasks,
          taskPageData: {},
          githubTaskDrawerWorkItem: null,
          worktreeNavHistoryIndex: nextHistoryIndex
        }
      })
  }
}
