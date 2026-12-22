import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { useRuntimeStatusByEnvironmentId } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useAppStore } from '@/store/index'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useAllWorktrees } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { localPreflightContextKey } from '@/runtime/hosts/preflight/local-preflight-context-key'
import { getLocalPreflightContext } from '@/runtime/hosts/preflight/local-preflight-context'
import { isEnvironmentRuntimeContextKey } from '@/runtime/hosts/observations/provider-runtime-context'
import { getScreenSubmitShortcutLabel } from '@/lib/keyboard/screen-submit-shortcut'
import { appStoreActions } from '@/store/actions'

export function useTaskPageStoreBindings() {
  // Why: this keys the cached model, so a language change still reaches copy built outside useTranslate.
  const uiLanguageRevision = useUiLanguageRevision()
  const settings = useAppStoreKey('settings')
  const persistedUIReady = useAppStoreKey('persistedUIReady')
  const taskResumeState = useAppStoreKey('taskResumeState')
  const setTaskResumeState = appStoreActions.setTaskResumeState
  const pageData = useAppStoreKey('taskPageData')
  const openTaskPage = appStoreActions.openTaskPage
  const closeTaskPage = appStoreActions.closeTaskPage
  const activeModal = useAppStoreKey('activeModal')
  const repos = useAppStoreKey('repos')
  const sshConnectionStates = useAppStoreKey('sshConnectionStates')
  const sshTargetLabels = useAppStoreKey('sshTargetLabels')
  const runtimeEnvironments = useAppStoreKey('runtimeEnvironments')
  const runtimeStatusByEnvironmentId = useRuntimeStatusByEnvironmentId()
  const allWorktrees = useAllWorktrees()
  const openModal = appStoreActions.openModal
  const updateSettings = appStoreActions.updateSettings
  const fetchWorkItemsAcrossRepos = appStoreActions.fetchWorkItemsAcrossRepos
  const fetchPRChecks = appStoreActions.fetchPRChecks
  const getCachedWorkItems = appStoreActions.getCachedWorkItems
  const setIssueSourcePreference = appStoreActions.setIssueSourcePreference
  // Eviction alone cannot restart fetch because its dependencies exclude workItemsCache.
  const workItemsInvalidationNonce = useAppStoreKey('workItemsInvalidationNonce')
  const preflightStatus = useAppStoreKey('preflightStatus')
  const preflightStatusChecked = useAppStoreKey('preflightStatusChecked')
  const preflightStatusContextKey = useAppStoreKey('preflightStatusContextKey')
  const preflightStatusLoading = useAppStoreKey('preflightStatusLoading')
  const refreshPreflightStatus = appStoreActions.refreshPreflightStatus
  const expectedPreflightContextKey = useAppStore((s) =>
    localPreflightContextKey(getLocalPreflightContext(s))
  )
  const preflightStatusCurrent = preflightStatusContextKey === expectedPreflightContextKey
  // Why: the shared preflight follows the focused host; only a local one answers for desktop-owned repos.
  const preflightDescribesDesktop = !isEnvironmentRuntimeContextKey(expectedPreflightContextKey)
  const submitShortcutLabel = getScreenSubmitShortcutLabel()
  return {
    uiLanguageRevision,
    settings,
    persistedUIReady,
    taskResumeState,
    setTaskResumeState,
    pageData,
    openTaskPage,
    closeTaskPage,
    activeModal,
    repos,
    sshConnectionStates,
    sshTargetLabels,
    runtimeEnvironments,
    runtimeStatusByEnvironmentId,
    allWorktrees,
    openModal,
    updateSettings,
    fetchWorkItemsAcrossRepos,
    fetchPRChecks,
    getCachedWorkItems,
    setIssueSourcePreference,
    workItemsInvalidationNonce,
    preflightStatus,
    preflightStatusChecked,
    preflightStatusContextKey,
    preflightStatusLoading,
    refreshPreflightStatus,
    expectedPreflightContextKey,
    preflightStatusCurrent,
    preflightDescribesDesktop,
    submitShortcutLabel
  }
}
export type TaskPageStoreBindingsModel = ReturnType<typeof useTaskPageStoreBindings>
