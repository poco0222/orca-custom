import type { AgentCatalogEntry } from '@/lib/agent-catalog/agent-catalog'
import type { TuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent-config'
import {
  isTuiAgentEnabled,
  normalizeDefaultTuiAgent
} from '../../../../../../shared/agent-launch/catalog/tui-agent-selection'
import { isCustomSupportedAgent } from '../../../../../../shared/agent-launch/custom-supported-agents'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'

export const DEFAULT_AGENT_AUTO_VALUE = 'auto'
export const DEFAULT_AGENT_BLANK_VALUE = 'blank'

export type DefaultAgentSelectValue =
  | typeof DEFAULT_AGENT_AUTO_VALUE
  | typeof DEFAULT_AGENT_BLANK_VALUE
  | TuiAgent

export function defaultTuiAgentToSelectValue(value: unknown): DefaultAgentSelectValue {
  const normalized = normalizeDefaultTuiAgent(value)
  // A saved agent this build removed is picked automatically at launch, so show it that way.
  if (normalized === null || (normalized !== 'blank' && !isCustomSupportedAgent(normalized))) {
    return DEFAULT_AGENT_AUTO_VALUE
  }
  return normalized
}

export function selectValueToDefaultTuiAgent(value: string): GlobalSettings['defaultTuiAgent'] {
  if (value === DEFAULT_AGENT_AUTO_VALUE) {
    return null
  }
  if (value === DEFAULT_AGENT_BLANK_VALUE) {
    return 'blank'
  }
  return isTuiAgent(value) ? value : null
}

export function resolveDefaultAgentSelectOptions({
  installedAgents,
  disabledTuiAgents,
  savedDefault,
  catalog
}: {
  installedAgents: readonly AgentCatalogEntry[]
  disabledTuiAgents?: readonly TuiAgent[] | null
  savedDefault: GlobalSettings['defaultTuiAgent'] | undefined
  catalog: readonly AgentCatalogEntry[]
}): AgentCatalogEntry[] {
  const enabledInstalled = installedAgents.filter((agent) =>
    isTuiAgentEnabled(agent.id, disabledTuiAgents)
  )
  const normalized = normalizeDefaultTuiAgent(savedDefault)
  if (
    !normalized ||
    normalized === 'blank' ||
    enabledInstalled.some((agent) => agent.id === normalized)
  ) {
    return enabledInstalled
  }
  const savedEntry = catalog.find((agent) => agent.id === normalized)
  return savedEntry ? [...enabledInstalled, savedEntry] : enabledInstalled
}
