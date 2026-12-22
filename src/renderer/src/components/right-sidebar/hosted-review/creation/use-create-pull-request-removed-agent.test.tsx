// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../../../shared/orca-profiles/constants'
import type { CommitMessageAgentChoice } from '../../../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import { useCreatePullRequestDialogFields } from './useCreatePullRequestDialogFields'

afterEach(cleanup)

function renderFields(agentId: CommitMessageAgentChoice) {
  const settings = getDefaultSettings('/tmp/removed-agent')
  settings.sourceControlAi = {
    ...settings.sourceControlAi!,
    enabled: true,
    agentId,
    customAgentCommand: 'my-tool {prompt}'
  }
  const onGenerate = vi.fn(async () => ({ result: null }))
  const { result } = renderHook(() =>
    useCreatePullRequestDialogFields({
      open: true,
      repoId: 'repo',
      worktreeId: 'repo::/wt',
      worktreePath: '/wt',
      branch: 'feature',
      eligibility: null,
      settings,
      target: { kind: 'local' },
      submitting: false,
      generation: {
        generating: false,
        generateError: null,
        onGenerate,
        onCancelGenerate: () => {}
      }
    })
  )
  act(() => result.current.setBase('main'))
  return { result, onGenerate }
}

it.each([
  ['kimi', 'Kimi'],
  ['custom', 'Custom command']
] as const)(
  'does not generate with a saved %s until another agent is picked',
  async (id, label) => {
    const { result, onGenerate } = renderFields(id)

    // The button stays, with the reason, instead of disappearing.
    expect(result.current.aiGenerationEnabled).toBe(true)
    expect(result.current.generateDisabled).toBe(true)
    expect(result.current.needsSupportedAgent).toBe(true)
    expect(result.current.generateDisabledReason).toContain(`${label} · Unavailable`)
    await act(async () => void (await result.current.handleGenerate()))
    expect(onGenerate).not.toHaveBeenCalled()

    const picked = { sourceControlAiResolvedParams: { agentId: 'claude' as const, model: 'haiku' } }
    await act(async () => void (await result.current.handleGenerate(picked)))
    expect(onGenerate).toHaveBeenCalledOnce()
  }
)

it('still generates with a saved supported agent', async () => {
  const { result, onGenerate } = renderFields('antigravity')
  expect(result.current.needsSupportedAgent).toBe(false)
  expect(result.current.generateDisabled).toBe(false)
  await act(async () => void (await result.current.handleGenerate()))
  expect(onGenerate).toHaveBeenCalledOnce()
})
