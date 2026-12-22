import { expect, it } from 'vitest'
import { isCustomSupportedAgent } from '../../agent-launch/custom-supported-agents'
import {
  getCommitMessageAgentCapability,
  listCommitMessageAgentCapabilities,
  listCommitMessageAgentIds,
  resolveCommitMessageAgentChoice
} from './generation/commit-message-agent-spec'
import { pickSourceControlLaunchAgent } from './source-control-launch-agent-selection'

it('never redirects an action saved for a retired assistant, even when an older host offers it', () => {
  const input = {
    detectedAgents: ['claude', 'cursor'] satisfies ('claude' | 'cursor')[],
    chosenOpensAsChat: () => true
  }
  expect(
    pickSourceControlLaunchAgent({ ...input, savedAgent: 'cursor', defaultAgent: 'claude' })
  ).toBeNull()
  expect(pickSourceControlLaunchAgent({ ...input, defaultAgent: 'cursor' })).toBeNull()
  expect(pickSourceControlLaunchAgent({ ...input, defaultAgent: null })).toBe('claude')
  expect(
    pickSourceControlLaunchAgent({ ...input, savedAgent: 'codex', defaultAgent: 'cursor' })
  ).toBe('codex')
  expect(resolveCommitMessageAgentChoice('cursor', 'claude')).toBeNull()
  expect(resolveCommitMessageAgentChoice(undefined, 'cursor')).toBeNull()
  expect(resolveCommitMessageAgentChoice(undefined, undefined)).toBe('claude')
})

it('only advertises supported generation capabilities', () => {
  const ids = listCommitMessageAgentIds()
  expect(ids).toEqual(expect.arrayContaining(['claude', 'codex', 'antigravity', 'dsh']))
  expect(ids.every(isCustomSupportedAgent)).toBe(true)
  expect(getCommitMessageAgentCapability('cursor')).toBeUndefined()
  for (const action of ['commitMessage', 'conversationName', 'dictationCleanup'] as const) {
    expect(listCommitMessageAgentCapabilities(action).map(({ id }) => id)).toEqual(ids)
  }
})
