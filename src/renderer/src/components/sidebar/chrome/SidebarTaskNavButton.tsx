import React from 'react'
import { EyeOff, List } from 'lucide-react'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { PER_REPO_FETCH_LIMIT } from '../../../../../shared/work-items/work-item-pagination'
import { getLocalPreflightContext } from '@/runtime/hosts/preflight/local-preflight-context'
import { cn } from '@/lib/class-names'
import { SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME } from './sidebar-nav-controls'
import { useAppStore } from '@/store/index'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { useRepoMap } from '@/store/repos/use-repository-catalog'
import { useTranslate } from '@/i18n/use-translate'
import { isGitRepoKind } from '../../../../../shared/repository/repo-kind'
import { getGitHubLandingQuery } from '../../../../../shared/work-items/task-github-search'
import { localPreflightContextKey } from '../../../runtime/hosts/preflight/local-preflight-context-key'
import { appStoreActions } from '@/store/actions'

function HideTaskSidebarMenu({ onHide }: { onHide: () => void }): React.JSX.Element {
  const t = useTranslate()
  return (
    <ContextMenuContent>
      <ContextMenuItem onSelect={onHide}>
        <EyeOff className="size-3.5" />
        {t('auto.components.sidebar.SidebarNav.d599269755', 'Hide from sidebar')}
      </ContextMenuItem>
    </ContextMenuContent>
  )
}

export function SidebarTaskNavButton(): React.JSX.Element | null {
  const t = useTranslate()
  const openTaskPage = appStoreActions.openTaskPage
  const updateSettings = appStoreActions.updateSettings
  const activeView = useAppStoreKey('activeView')
  const repos = useAppStoreKey('repos')
  const repoMap = useRepoMap()
  const showTasksButton = useAppStoreKey(
    'settings',
    (settings) => settings?.showTasksButton !== false
  )
  const preflightStatusChecked = useAppStoreKey('preflightStatusChecked')
  const preflightStatusContextKey = useAppStoreKey('preflightStatusContextKey')
  const refreshPreflightStatus = appStoreActions.refreshPreflightStatus
  const expectedPreflightContextKey = useAppStore((s) =>
    localPreflightContextKey(getLocalPreflightContext(s))
  )
  const prefetchWorkItems = appStoreActions.prefetchWorkItems
  const activeRepoId = useAppStoreKey('activeRepoId')
  const landingTaskQuery = useAppStoreFields(['taskResumeState', 'settings'], (s) =>
    getGitHubLandingQuery(s.taskResumeState, s.settings?.defaultTaskViewPreset)
  )
  const preflightStatusCurrent = preflightStatusContextKey === expectedPreflightContextKey
  React.useEffect(() => {
    if (!preflightStatusChecked || !preflightStatusCurrent) {
      void refreshPreflightStatus()
    }
  }, [preflightStatusChecked, preflightStatusCurrent, refreshPreflightStatus])

  const handlePrefetch = React.useCallback(() => {
    const activeRepo = activeRepoId ? (repoMap.get(activeRepoId) ?? null) : null
    const activeGitRepo = activeRepo && isGitRepoKind(activeRepo) ? activeRepo : null
    const firstGitRepo = activeGitRepo ?? repos.find((r) => isGitRepoKind(r))
    if (firstGitRepo?.path) {
      prefetchWorkItems(firstGitRepo.id, firstGitRepo.path, PER_REPO_FETCH_LIMIT, landingTaskQuery)
    }
  }, [activeRepoId, landingTaskQuery, prefetchWorkItems, repoMap, repos])

  const hideTasksButton = React.useCallback(() => {
    void updateSettings({ showTasksButton: false })
  }, [updateSettings])

  if (!showTasksButton) {
    return null
  }

  const tasksActive = activeView === 'tasks'

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className="group relative inline-flex h-[26px] min-w-0 items-center rounded-md">
          <button
            type="button"
            onClick={() => openTaskPage()}
            onPointerEnter={handlePrefetch}
            onFocus={handlePrefetch}
            aria-current={tasksActive ? 'page' : undefined}
            className={cn(
              'inline-flex h-full min-w-0 items-center gap-1.5 rounded-md px-2 text-left text-[12px] font-medium tracking-tight whitespace-nowrap transition-colors',
              tasksActive
                ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
                : 'text-worktree-sidebar-foreground/65 group-hover:bg-worktree-sidebar-foreground/8 group-hover:text-worktree-sidebar-foreground'
            )}
          >
            <List
              className={cn(
                'size-3.5 shrink-0',
                !tasksActive && SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME
              )}
              strokeWidth={tasksActive ? 2.25 : 1.75}
            />
            <span className="truncate">
              {t('auto.components.sidebar.SidebarNav.fee535205b', 'Tasks')}
            </span>
          </button>
        </div>
      </ContextMenuTrigger>
      <HideTaskSidebarMenu onHide={hideTasksButton} />
    </ContextMenu>
  )
}
