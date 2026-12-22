import { isCustomSupportedAgent } from '../../../../shared/agent-launch/custom-supported-agents'
import type {
  Automation,
  AutomationBotTarget,
  AutomationUpdateInput
} from '../../../../shared/automations/automation-definition'
import { sameBotAgentSetup } from '../../../../shared/bots/bot-agent-setup'
import type { RuntimeAutomationCreateInput } from './runtime-automation-run-context'

export function assertAutomationCreateProvider(input: RuntimeAutomationCreateInput): void {
  if (!input.bot && !isCustomSupportedAgent(input.agentId)) {
    throw new Error(`Unsupported automation provider: ${input.agentId}`)
  }
}

export function checkAutomationProviderPatch(
  current: Automation,
  patch: AutomationUpdateInput
): void {
  if (patch.agentId === undefined || isCustomSupportedAgent(patch.agentId)) {
    return
  }
  if (patch.agentId !== current.agentId) {
    throw new Error(`Unsupported automation provider: ${patch.agentId}`)
  }
  // Older editors echo the saved provider when disabling a schedule. Never write it back.
  delete patch.agentId
}

/** A saved retired setup can be echoed by a metadata edit, but never newly selected or re-enabled. */
export function botProviderRefusal(
  target: AutomationBotTarget,
  agent: string,
  current?: Automation,
  enabled?: boolean
): string | undefined {
  const unsupported = [target.agentSetup?.agent, agent].find(
    (id) => id !== undefined && !isCustomSupportedAgent(id)
  )
  if (!unsupported) {
    return
  }
  if (
    current?.bot &&
    enabled !== true &&
    current.bot.botId === target.botId &&
    current.bot.runsIn === target.runsIn &&
    sameBotAgentSetup(current.bot.agentSetup, target.agentSetup)
  ) {
    return
  }
  return `Unsupported automation provider: ${unsupported}`
}

export function checkBotProviderPatch(
  current: Automation,
  patch: AutomationUpdateInput,
  agent: string
): void {
  const target = patch.bot ?? current.bot
  if (!target) {
    return
  }
  const refusal = botProviderRefusal(target, agent, current, patch.enabled)
  if (refusal) {
    throw new Error(refusal)
  }
  if (patch.agentId !== undefined && !isCustomSupportedAgent(patch.agentId)) {
    delete patch.agentId
  }
}
