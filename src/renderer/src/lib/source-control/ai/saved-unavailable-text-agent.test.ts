import { describe, expect, it } from 'vitest'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import type { CommitMessageAgentChoice } from '../../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import {
  savedUnavailableTextAgent,
  savedUnavailableTextRecipe
} from './saved-unavailable-text-agent'

function settings(
  shared: CommitMessageAgentChoice | null,
  action?: { agentId?: CommitMessageAgentChoice | null }
) {
  const base = getDefaultSettings('/tmp/unavailable-agent').sourceControlAi!
  return {
    sourceControlAi: {
      ...base,
      agentId: shared,
      actions: { commitMessage: { commandInputTemplate: 'Mine: {basePrompt}', ...action } }
    }
  }
}

describe('savedUnavailableTextAgent', () => {
  it.each([
    ['a removed shared agent', settings('kimi'), 'kimi'],
    ['a shared custom command', settings('custom'), 'custom'],
    ["the action's removed agent", settings('claude', { agentId: 'opencode' }), 'opencode'],
    ["the action's own supported agent", settings('kimi', { agentId: 'codex' }), null],
    ['a supported shared agent', settings('claude'), null],
    ['no saved agent', settings(null), null]
  ])('reads %s', (_name, saved, expected) => {
    expect(savedUnavailableTextAgent(saved, null, 'commitMessage')).toBe(expected)
  })

  it('lets a repository pick win both ways', () => {
    const repo = (agentId: CommitMessageAgentChoice) => ({
      sourceControlAi: { actionOverrides: { commitMessage: { agentId } } }
    })
    expect(savedUnavailableTextAgent(settings('kimi'), repo('claude'), 'commitMessage')).toBeNull()
    expect(savedUnavailableTextAgent(settings('claude'), repo('kimi'), 'commitMessage')).toBe(
      'kimi'
    )
  })

  it('keeps the rest of the saved recipe', () => {
    expect(savedUnavailableTextRecipe(settings('kimi'), null, 'commitMessage')).toMatchObject({
      agentId: 'kimi',
      commandInputTemplate: 'Mine: {basePrompt}'
    })
  })
})
