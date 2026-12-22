import type { GitHubWorkItem } from '../../../../shared/github/work-items/work-item-types'
import {
  getTaskSourceCacheScope,
  type TaskSourceContext
} from '../../../../shared/work-items/task-source-context'
import { parseCmdJTaskSourceUrl } from '@/lib/workspace/search/worktrees/worktree-palette-task-url-match'
import { isWorktreePaletteQueryTooLarge } from '../../../../shared/palette-match/worktree-palette-query-bounds'

export type CmdJTaskSearchResult = {
  id: string
  issue: GitHubWorkItem
  title: string
  identifier: string
  status: string
  sourceContext: TaskSourceContext
  initialRepoId: string | null
  hostLabel: string
}

export function isCmdJTaskSearchQuery(query: string): boolean {
  const text = query.trim()
  return (
    text.length >= 2 &&
    !isWorktreePaletteQueryTooLarge(text) &&
    !/^\w+:\/\//.test(text) &&
    !parseCmdJTaskSourceUrl(text)
  )
}

export function makeCmdJTaskSearchResult(
  issue: GitHubWorkItem,
  sourceContext: TaskSourceContext,
  initialRepoId: string | null,
  hostLabel: string
): CmdJTaskSearchResult {
  return {
    id: `task:${getTaskSourceCacheScope(sourceContext)}:${issue.url}`,
    issue,
    title: issue.title,
    identifier: `#${issue.number}`,
    status: issue.state,
    sourceContext,
    initialRepoId,
    hostLabel
  }
}

export function mergeCmdJTaskSearchResults(
  groups: readonly (readonly CmdJTaskSearchResult[])[]
): CmdJTaskSearchResult[] {
  const results = new Map<string, CmdJTaskSearchResult>()
  for (const group of groups) {
    for (const result of group) {
      results.set(result.id, result)
    }
  }
  return [...results.values()]
    .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
    .slice(0, 30)
}
