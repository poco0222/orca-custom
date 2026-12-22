import type { AgentPickerEntry } from '../../../../../../../shared/agent-launch/picker/agent-launch-picker'
import type { AgentSessionOptionChoice } from '../../../../../../../shared/agent-session/agent-session-wire'
import { agentSessionEffortLevels } from '../../../../../../../shared/agent-session/options/model-catalog/agent-session-effort-levels'
import { structuredModelEfforts } from '../../../../../../../shared/agent-session/options/model-catalog/structured-agent-session-discovered-model'
import {
  isReadOnlySessionOptionValue,
  type SessionOptionDescriptor
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'

/** After an account switch Codex can report only the saved level while the picker still lists the model's. */
export function codexListedEfforts(
  entry: AgentPickerEntry | undefined,
  model: SessionOptionDescriptor | undefined,
  effort: SessionOptionDescriptor
): AgentSessionOptionChoice[] | null {
  if (
    entry?.agent !== 'codex' ||
    entry.catalog.origin === 'unknown' ||
    effort.disabledReason ||
    !isReadOnlySessionOptionValue(effort) ||
    !model?.settable ||
    model.valueSource === 'unknown' ||
    model.fallbackModel
  ) {
    return null
  }
  const listed = entry.catalog.models.find((candidate) => candidate.id === model.kind.currentValue)
  return listed && agentSessionEffortLevels(listed) ? structuredModelEfforts(listed) : null
}

export function codexPickerOffersEffort(
  entry: AgentPickerEntry | undefined,
  live: readonly SessionOptionDescriptor[],
  picked: Record<string, string> | undefined,
  row: SessionOptionDescriptor
): boolean {
  const model = live.find((candidate) => candidate.id === 'model')
  return (
    picked?.model !== undefined &&
    model?.kind.currentValue === picked.model &&
    codexListedEfforts(entry, model, row)?.some((level) => level.value === picked.effort) === true
  )
}
