import { describe, expect, it } from 'vitest'
import { TUI_AGENT_AUTO_PICK_ORDER } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import { buildAgentCatalogEntries } from './agent-catalog-entries'

describe('agent launcher order', () => {
  it('lists exactly the agents this build keeps, in launcher order', () => {
    expect(buildAgentCatalogEntries().map((entry) => entry.id)).toEqual([
      'claude',
      'claude-agent-teams',
      'codex',
      'antigravity',
      'grok',
      'dsh',
      'gemini'
    ])
    expect(buildAgentCatalogEntries()).toHaveLength(TUI_AGENT_AUTO_PICK_ORDER.length)
  })
})
