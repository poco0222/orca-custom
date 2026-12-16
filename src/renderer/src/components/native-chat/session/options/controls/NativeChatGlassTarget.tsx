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
  const { currentModel, optionRows } = useAgentLaunchSetupState(
    entry,
    draft,
    target.switching,
    false
  )
  useDemandSetupModelEfforts(entry, currentModel)
  useLayoutEffect(() => {
    publish({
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
  }, [entry, currentModel, optionRows, draft, publish, target])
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
