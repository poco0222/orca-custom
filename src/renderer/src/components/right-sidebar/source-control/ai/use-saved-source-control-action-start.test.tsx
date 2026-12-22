// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import { getDefaultSettings } from '../../../../../../shared/orca-profiles/constants'
import { captureSourceControlActionSelection } from '../../../../../../shared/source-control/ai/source-control-ai-operation-policy'
import { useSavedSourceControlActionStart } from './use-saved-source-control-action-start'

const start = vi.hoisted(() => vi.fn(async () => true))
vi.mock('./runSourceControlAgentActionStart', () => ({ runSourceControlAgentActionStart: start }))

afterEach(cleanup)

it('opens the editor instead of starting another agent for a removed one', async () => {
  const settings = {
    ...getDefaultSettings('/tmp/removed-agent'),
    defaultTuiAgent: 'claude' as const
  }
  settings.sourceControlAi!.actions = { resolveConflicts: { agentId: 'kimi' } }
  // An older host may still report the removed CLI as installed.
  useAppStore.setState({
    settings,
    localDetectedAgentIdsByContext: { host: ['claude', 'kimi'] }
  })
  const onFallback = vi.fn()
  const { result } = renderHook(() => useSavedSourceControlActionStart())

  await act(() =>
    result.current.start({
      selection: captureSourceControlActionSelection({ settings, actionId: 'resolveConflicts' }),
      repo: null,
      basePrompt: 'fix',
      actionId: 'resolveConflicts',
      worktreeId: 'repo::/wt',
      groupId: 'group',
      connectionId: null,
      launchSource: 'conflict_resolution',
      promptDelivery: 'submit-after-ready',
      onClose: () => {},
      onFallback
    })
  )

  expect(onFallback).toHaveBeenCalledOnce()
  expect(start).not.toHaveBeenCalled()
})
