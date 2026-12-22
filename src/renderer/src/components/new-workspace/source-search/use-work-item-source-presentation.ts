import { useEffect, useMemo } from 'react'
import { CaseSensitive, LoaderCircle, Search } from 'lucide-react'
import { parseGitHubIssueOrPRLink } from '../../../../../shared/github/repositories/links'
import { resolveSmartWorkspaceCommandValue } from '../../../../../shared/new-workspace/smart-workspace-command-value'
import {
  buildSmartWorkspaceSourceRows,
  getVisibleBranchResults,
  getVisibleHeldProviderResults,
  isBlockingTaskUrlResolution,
  type SmartWorkspaceSourceRow
} from '../../../../../shared/new-workspace/smart-workspace-source-results'
import { isSmartWorkspaceSourceQueryWithinLimit } from '../../../../../shared/new-workspace/smart-workspace-source-query'
import { RESULT_LIMIT, type RowEntry } from '../name-field/smart-workspace-name-field-model'
import type { useWorkItemSourceFoundation } from './use-work-item-source-foundation'

function isTypedTextSourceRow(row: RowEntry): boolean {
  return row.kind === 'use-name' || row.kind === 'create-branch'
}

// The shared row builder still serves clients that list other trackers.
function isSupportedSourceRow(row: SmartWorkspaceSourceRow): row is RowEntry {
  return row.kind !== 'gitlab' && row.kind !== 'linear' && row.kind !== 'jira'
}

export function useWorkItemSourcePresentation(
  foundation: ReturnType<typeof useWorkItemSourceFoundation>
) {
  const {
    branches,
    mode,
    branchResultsSource,
    selectedRepo,
    value,
    githubItems,
    debouncedQuery,
    commandValue,
    setCommandValue,
    githubLoading,
    branchesLoading,
    typedTextEnabled
  } = foundation
  const githubUrlIntent = useMemo(
    () =>
      isSmartWorkspaceSourceQueryWithinLimit(value) && (mode === 'smart' || mode === 'github')
        ? parseGitHubIssueOrPRLink(value)
        : null,
    [mode, value]
  )
  const rows = useMemo<RowEntry[]>(() => {
    const results = buildSmartWorkspaceSourceRows({
      branches: getVisibleBranchResults({
        branches,
        mode,
        resultRepoId: branchResultsSource?.repoId ?? null,
        resultQuery: branchResultsSource?.query ?? null,
        selectedRepoId: selectedRepo?.id ?? null,
        value
      }),
      githubItems: getVisibleHeldProviderResults({ items: githubItems, value, debouncedQuery }),
      gitlabAvailable: false,
      gitlabItems: [],
      linearAvailable: false,
      linearIssues: [],
      githubUrlIntent,
      mode,
      resultLimit: RESULT_LIMIT,
      value
    }).filter(isSupportedSourceRow)
    return typedTextEnabled ? results : results.filter((row) => !isTypedTextSourceRow(row))
  }, [
    typedTextEnabled,
    branches,
    branchResultsSource,
    debouncedQuery,
    githubItems,
    githubUrlIntent,
    mode,
    selectedRepo?.id,
    value
  ])
  const { typedTextActionRow, searchResultRows } = useMemo(() => {
    const typedTextRow = rows.find(isTypedTextSourceRow) ?? null
    return {
      typedTextActionRow: typedTextRow,
      searchResultRows: typedTextRow ? rows.filter((row) => row !== typedTextRow) : rows
    }
  }, [rows])

  // Why: live input leads debounced search; freeze highlight until the query catches up.
  const trimmedValue = isSmartWorkspaceSourceQueryWithinLimit(value) ? value.trim() : ''
  const trimmedDebouncedQuery = isSmartWorkspaceSourceQueryWithinLimit(debouncedQuery)
    ? debouncedQuery.trim()
    : ''
  const isQueryStale = trimmedValue.length > 0 && trimmedDebouncedQuery !== trimmedValue
  // Why: unambiguous refs highlight their source row instead of the typed-text fallback.
  const sourceIntent = useMemo<'github' | null>(
    () =>
      trimmedValue &&
      (/^#\d+$/.test(trimmedValue) || parseGitHubIssueOrPRLink(trimmedValue) !== null)
        ? 'github'
        : null,
    [trimmedValue]
  )
  const blockingTaskUrlResolution = isBlockingTaskUrlResolution({
    sourceIntent,
    isQueryStale,
    githubLoading,
    gitlabLoading: false
  })
  const resolvedCommandValue = resolveSmartWorkspaceCommandValue({
    currentValue: commandValue,
    rows,
    isQueryStale,
    sourceIntent
  })
  // Why: ignored stale cmdk changes must not reappear after the query settles.
  useEffect(() => {
    if (commandValue === resolvedCommandValue) {
      return
    }
    setCommandValue(resolvedCommandValue)
  }, [commandValue, resolvedCommandValue, setCommandValue])
  const loading = githubLoading || branchesLoading
  // Why: only spin on first load, not refreshes with retained rows.
  const showSearchSpinner = loading && searchResultRows.length === 0
  const ActiveInputIcon =
    mode === 'text' ? CaseSensitive : showSearchSpinner ? LoaderCircle : Search

  return {
    rows,
    typedTextActionRow,
    searchResultRows,
    isQueryStale,
    resolvedCommandValue,
    loading,
    showSearchSpinner,
    blockingTaskUrlResolution,
    ActiveInputIcon
  }
}
