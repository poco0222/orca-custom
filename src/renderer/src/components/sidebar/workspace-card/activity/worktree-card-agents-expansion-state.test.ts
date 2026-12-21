// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import {
  clearWorktreeAgentExpansionStateForTests,
  holdWorktreeAgentListCollapsed,
  useWorktreeAgentExpansionState
} from './worktree-card-agents-expansion-state'

afterEach(() => clearWorktreeAgentExpansionStateForTests())

it('folds a held card without saving the fold, and edits during the hold land on the saved disclosure', () => {
  const { result } = renderHook(() => useWorktreeAgentExpansionState('w1', undefined))
  expect(result.current.compactRootListExpanded).toBe(true)

  let release = (): void => {}
  act(() => {
    release = holdWorktreeAgentListCollapsed('w1', undefined)
  })
  expect(result.current.compactRootListExpanded).toBe(false)

  act(() => result.current.toggleLineageParent('pane-a'))
  expect(result.current.compactRootListExpanded).toBe(false)
  expect(result.current.expandedLineageParents.has('pane-a')).toBe(true)

  act(() => release())
  expect(result.current.compactRootListExpanded).toBe(true)
  expect(result.current.expandedLineageParents.has('pane-a')).toBe(true)
})
