import { describe, expect, it } from 'vitest'
import { AI_TEXT_ACTION_IDS } from '../../../../../shared/source-control/ai/recipes/source-control-ai-actions'
import { isCustomSupportedAgent } from '../../../../../shared/agent-launch/custom-supported-agents'
import { buildCommitMessageBaseEntries } from '../../source-control-agent-picker/ai-commit-pr-picker'
import {
  getAgentCatalogForAction,
  getSourceControlActionAgentSupportText,
  getSourceControlActionAgentWarningText
} from './source-control-action-recipe-options'

describe('text action agents', () => {
  it('names and offers only agents this build can run', () => {
    for (const actionId of AI_TEXT_ACTION_IDS) {
      const support = getSourceControlActionAgentSupportText(actionId) ?? ''
      expect(support).toContain('Claude')
      expect(support).not.toMatch(/OpenCode|Copilot|Custom command/)
      const offered = getAgentCatalogForAction(actionId, null)
      expect(offered.length).toBeGreaterThan(0)
      expect(offered.every((agent) => isCustomSupportedAgent(agent.id))).toBe(true)
    }
    const entries = buildCommitMessageBaseEntries('commitMessage')
    expect(entries.map((entry) => entry.agent)).toContain('codex')
    expect(entries.every((entry) => isCustomSupportedAgent(entry.agent))).toBe(true)
  })

  it('asks for another agent when a saved one was removed', () => {
    expect(getSourceControlActionAgentWarningText('commitMessage', 'opencode')).toContain(
      'OpenCode cannot run'
    )
    expect(getSourceControlActionAgentWarningText('commitMessage', 'custom')).toContain(
      'Custom command cannot run'
    )
    expect(getSourceControlActionAgentWarningText('fixChecks', 'opencode')).toBe(
      'OpenCode · Unavailable'
    )
    expect(getSourceControlActionAgentWarningText('commitMessage', 'codex')).toBeNull()
    expect(getSourceControlActionAgentWarningText('fixChecks', 'codex')).toBeNull()
  })
})
