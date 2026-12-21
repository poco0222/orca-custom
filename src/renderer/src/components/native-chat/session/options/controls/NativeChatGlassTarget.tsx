import { useLayoutEffect, useMemo } from 'react'
import {
  agentLaunchSetupShownChoices,
  useAgentLaunchSetupState,
  useDemandSetupModelEfforts
} from '../../../../agent/agent-launch-setup-state'
import { optionEdit } from '../../../../agent/AgentLaunchSetupFooter'
import {
  codexChatPickDefaults,
  type AgentPickerEntry,
  type AgentPickerDraft
} from '../../../../../../../shared/agent-launch/picker/agent-launch-picker'
import { agentPickerEffectiveChoices } from '../../../../../../../shared/agent-launch/picker/agent-launch-picker-effective-choices'
import { applyAgentPickerEdit } from '../../../../../../../shared/agent-launch/picker/agent-launch-picker-edits'
import {
  switchModelLabel,
  switchOptionsFromChoices,
  harnessSwitcherValue
} from './native-chat-harness-switcher-options'
import type { NativeChatHarnessSwitchControl } from '../structured/use-native-chat-harness-switch'
import { isTuiAgent } from '../../../../../../../shared/agent-launch/catalog/tui-agent-config'
import { useHarnessSwitcherEntries } from './use-harness-switcher-entries'
import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'

export function switchChatTarget(
  harnessSwitch: NativeChatHarnessSwitchControl,
  agent: string,
  chat?: AgentPickerDraft,
  entry?: AgentPickerEntry
) {
  const choices = chat && entry ? agentLaunchSetupShownChoices(entry, chat) : chat?.choices
  const defaults =
    chat && entry
      ? codexChatPickDefaults(
          entry,
          choices?.model && !chat.delegated?.includes('model')
            ? { ...chat, choices: { ...chat.choices, model: choices.model } }
            : chat,
          { ignoreEffortDelegation: true }
        )
      : {}
  const shownOptions =
    chat &&
    entry?.agent === 'codex' &&
    choices?.options?.serviceTier !== undefined &&
    agentPickerEffectiveChoices(entry, chat).options?.serviceTier === undefined
      ? Object.fromEntries(Object.entries(choices.options).filter(([key]) => key !== 'serviceTier'))
      : choices?.options
  const picked = choices
    ? switchOptionsFromChoices({ ...choices, options: { ...defaults, ...shownOptions } })
    : undefined
  const label = entry && choices ? switchModelLabel(entry, choices) : undefined
  return harnessSwitch.switchTo(agent, picked, label)
}

export type TargetOptions = {
  loading: boolean
  options: readonly SessionOptionDescriptor[]
  set: (row: SessionOptionDescriptor, value: SessionOptionValue) => void
}
type Props = {
  target: NativeChatHarnessSwitchControl
  publish: (options: TargetOptions | null) => void
}
function SelectedTarget({
  target,
  publish,
  entry,
  draft
}: Props & { entry: AgentPickerEntry; draft: AgentPickerDraft }) {
  const { currentModel, optionRows, catalogPending } = useAgentLaunchSetupState(
    entry,
    draft,
    target.switching,
    false
  )
  useDemandSetupModelEfforts(entry, currentModel)
  useLayoutEffect(() => {
    publish({
      loading: Boolean(catalogPending || entry.structuredDefaultsPending),
      options: optionRows,
      set: (row, value) => {
        const edit = optionEdit(entry, row, value, currentModel)
        if (edit) {
          void switchChatTarget(
            target,
            entry.agent,
            applyAgentPickerEdit(entry, draft, edit),
            entry
          )
        }
      }
    })
    return () => publish(null)
  }, [entry, currentModel, catalogPending, optionRows, draft, publish, target])
  return null
}

function TargetEntry({ entries, ...props }: Props & { entries: AgentPickerEntry[] }) {
  const { target } = props
  const entry = entries.find((item) => item.agent === target.selectedAgent)
  const draft = useMemo(
    () => harnessSwitcherValue(target.pickedTargetSelection, target.activeAgent, []),
    [target.pickedTargetSelection, target.activeAgent]
  )
  return entry && draft && entry.agent === draft.agent ? (
    <SelectedTarget {...props} entry={entry} draft={draft} />
  ) : null
}
function ObservedTarget(props: Props) {
  const entries = useHarnessSwitcherEntries(
    props.target,
    isTuiAgent(props.target.selectedAgent) ? props.target.selectedAgent : undefined
  )
  return <TargetEntry {...props} entries={entries} />
}
export function NativeChatGlassTarget(props: Props) {
  return props.target.entries ? (
    <TargetEntry {...props} entries={props.target.entries} />
  ) : (
    <ObservedTarget {...props} />
  )
}

export function hasGlassOptions(options: readonly SessionOptionDescriptor[]) {
  return options.some(
    (o) =>
      !o.action &&
      ['effort', 'serviceTier', 'fastMode'].includes(o.id) &&
      (o.kind.type === 'select'
        ? o.kind.choices.length > 0
        : o.kind.type === 'boolean' && o.id === 'fastMode')
  )
}

export const speedName = (value: string) =>
  value === 'priority' ? 'fast' : value === 'default' ? 'standard' : value

export function glassSpeedOption(options: readonly SessionOptionDescriptor[]) {
  return (
    options.find((o) => o.id === 'serviceTier' && !o.action) ??
    options.find((o) => o.id === 'fastMode' && !o.action)
  )
}

export function selectedTier(
  speed: SessionOptionDescriptor | undefined,
  target?: NativeChatHarnessSwitchControl,
  /** The live session's model source; target rows describe another agent, so it is ignored there. */
  modelSource?: SessionOptionDescriptor['valueSource']
) {
  const pending = target?.pickedTargetSelection?.options ?? target?.pendingSwitch
  if (pending?.serviceTier) {
    return pending.serviceTier
  }
  if (pending?.fastMode !== undefined) {
    return pending.fastMode === 'true' ? 'priority' : 'default'
  }
  if (!speed) {
    return undefined
  }
  if (speed.valueSource === 'unknown') {
    // Why: Codex reports no tier until one is set, and with the agent's own default model nothing
    // overrides it, so the turn runs Standard. An explicit or unknown model may carry its own tier.
    return !target &&
      modelSource === 'default' &&
      speed.id === 'serviceTier' &&
      speed.kind.type === 'select' &&
      speed.kind.currentValue === undefined
      ? 'default'
      : undefined
  }
  if (speed.kind.type === 'boolean') {
    return speed.kind.currentValue ? 'priority' : 'default'
  }
  // A settled launch row can know Standard without an explicit CLI override.
  return (
    speed.kind.currentValue ??
    (speed.valueSource === 'default' && speed.id === 'serviceTier' ? 'default' : undefined)
  )
}

export function focusSlider(e: Event) {
  if (!(e.currentTarget instanceof HTMLElement)) {
    return
  }
  const slider = e.currentTarget.querySelector<HTMLElement>('[role=slider]')
  if (slider) {
    e.preventDefault()
    slider.focus({ preventScroll: true })
  }
}
