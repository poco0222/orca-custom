import type { TuiAgent } from './catalog/tui-agent'

// Keep historical IDs in the full catalog so saved sessions still decode.
export const customAgentOrder: readonly TuiAgent[] = [
  'claude',
  'claude-agent-teams',
  'codex',
  'antigravity',
  'grok',
  'dsh',
  'gemini'
]
const supportedAgents = new Set<string>(customAgentOrder)

export function isCustomSupportedAgent(id: string): boolean {
  return supportedAgents.has(id)
}
