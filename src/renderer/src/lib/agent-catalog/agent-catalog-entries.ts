import { TUI_AGENT_AUTO_PICK_ORDER } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import { primaryAgentCatalogEntries } from './agent-catalog-entries-primary'
import type { AgentCatalogEntry } from './agent-catalog'

export function buildAgentCatalogEntries(): AgentCatalogEntry[] {
  return primaryAgentCatalogEntries().sort(
    (a, b) => TUI_AGENT_AUTO_PICK_ORDER.indexOf(a.id) - TUI_AGENT_AUTO_PICK_ORDER.indexOf(b.id)
  )
}
