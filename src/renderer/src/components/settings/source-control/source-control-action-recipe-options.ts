import { isCustomSupportedAgent } from '../../../../../shared/agent-launch/custom-supported-agents'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import {
  AI_TEXT_ACTION_IDS,
  SOURCE_CONTROL_TEXT_ACTION_IDS,
  type AiActionId,
  type AiTextActionId,
  type SourceControlActionId,
  type SourceControlTextActionId
} from '../../../../../shared/source-control/ai/recipes/source-control-ai-actions'
import {
  type CommitMessageAgentCapability,
  type CustomAgentId,
  isCustomAgentId,
  listCommitMessageAgentCapabilities
} from '../../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import {
  getAgentCatalog,
  getAgentLabel,
  type AgentCatalogEntry
} from '@/lib/agent-catalog/agent-catalog'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export const AI_TEXT_ACTION_ID_SET = new Set<string>(AI_TEXT_ACTION_IDS)
export const SOURCE_CONTROL_TEXT_ACTION_ID_SET = new Set<string>(SOURCE_CONTROL_TEXT_ACTION_IDS)

export function getSourceControlActionLabel(
  actionId: SourceControlActionId,
  t: Translate = translate
): string {
  switch (actionId) {
    case 'commitMessage':
      return t('settings.sourceControl.actionLabel.commitMessage', 'Commit message')
    case 'pullRequest':
      return t('settings.sourceControl.actionLabel.pullRequest', 'Pull request details')
    case 'branchName':
      return t('settings.sourceControl.actionLabel.branchName', 'Branch name')
    case 'fixCommitFailure':
      return t('settings.sourceControl.actionLabel.fixCommitFailure', 'Commit failure fixes')
    case 'fixPushFailure':
      return t('settings.sourceControl.actionLabel.fixPushFailure', 'Push failure fixes')
    case 'fixChecks':
      return t('settings.sourceControl.actionLabel.fixChecks', 'Broken checks fixes')
    case 'resolveConflicts':
      return t('settings.sourceControl.actionLabel.resolveConflicts', 'Conflict resolution')
    case 'resolveComments':
      return t('settings.sourceControl.actionLabel.resolveComments', 'Review comment resolution')
  }
}

export function isSourceControlTextActionId(
  actionId: AiActionId
): actionId is SourceControlTextActionId {
  return SOURCE_CONTROL_TEXT_ACTION_ID_SET.has(actionId)
}

function isAiTextActionId(actionId: AiActionId): actionId is AiTextActionId {
  return AI_TEXT_ACTION_ID_SET.has(actionId)
}

// The shared list keeps removed agents so their saved models still read.
function runnableTextAgents(actionId: AiTextActionId): CommitMessageAgentCapability[] {
  return listCommitMessageAgentCapabilities(actionId).filter((capability) =>
    isCustomSupportedAgent(capability.id)
  )
}

function textGenerationAgentIds(actionId: AiTextActionId): Set<string> {
  return new Set(runnableTextAgents(actionId).map((capability) => capability.id))
}

export const getActionDescriptions = createLocalizedCatalog((): Record<AiActionId, string> => ({
  conversationName: translate(
    'settings.chat.names.recipeDescription',
    'Generate a short name from the first message in a new chat.'
  ),
  dictationCleanup: translate(
    'settings.voice.cleanup.recipeDescription',
    'Clean up dictated text before it lands.'
  ),
  commitMessage: translate(
    'auto.components.settings.source.control.action.recipe.options.commitMessage',
    'Generate the commit message from staged changes.'
  ),
  pullRequest: translate(
    'auto.components.settings.source.control.action.recipe.options.pullRequest',
    'Generate the hosted review title and description.'
  ),
  branchName: translate(
    'auto.components.settings.source.control.action.recipe.options.branchName',
    'Rename Orca-created branches from the initial agent task.'
  ),
  fixCommitFailure: translate(
    'auto.components.settings.source.control.action.recipe.options.fixCommitFailure',
    'Start an agent when a commit hook or git commit fails.'
  ),
  fixPushFailure: translate(
    'auto.components.settings.source.control.action.recipe.options.fixPushFailure',
    'Start an agent when a pre-push hook or git push fails.'
  ),
  fixChecks: translate(
    'auto.components.settings.source.control.action.recipe.options.fixChecks',
    'Start an agent from failed hosted-review checks.'
  ),
  resolveConflicts: translate(
    'auto.components.settings.source.control.action.recipe.options.resolveConflicts',
    'Start an agent for local or hosted-review merge conflicts.'
  ),
  resolveComments: translate(
    'auto.components.settings.source.control.action.recipe.options.resolveComments',
    'Start an agent from selected unresolved PR or MR comments.'
  )
}))

// The model picker owns the model, so the example names no model that could differ from what runs.
export const SOURCE_CONTROL_AGENT_ARGS_PLACEHOLDER = '--flag value'

// Only text generators can run these actions; retain unsupported saved selections for visibility.
export function getAgentCatalogForAction(
  actionId: AiActionId,
  selectedAgent: TuiAgent | CustomAgentId | null | undefined
): AgentCatalogEntry[] {
  if (!isAiTextActionId(actionId)) {
    return getAgentCatalog()
  }
  const agentIds = textGenerationAgentIds(actionId)
  return getAgentCatalog().filter((agent) => agentIds.has(agent.id) || agent.id === selectedAgent)
}

function formatSupportedAgentLabels(actionId: AiTextActionId): string {
  return runnableTextAgents(actionId)
    .map((capability) => capability.label)
    .join(', ')
}

export function getSourceControlActionAgentSupportText(
  actionId: AiActionId,
  t: Translate = translate
): string | null {
  if (!isAiTextActionId(actionId)) {
    return null
  }
  return t(
    'auto.components.settings.source.control.action.recipe.options.supportedAgents',
    'Supported agents for this recipe: {{value0}}.',
    { value0: formatSupportedAgentLabels(actionId) }
  )
}

/** Names a saved agent this build can't run, for the picker that still holds it. */
export function agentUnavailableLabel(
  agent: TuiAgent | CustomAgentId,
  t: Translate = translate
): string {
  const label = isCustomAgentId(agent)
    ? t(
        'auto.components.settings.source.control.action.recipe.options.customCommand',
        'Custom command'
      )
    : getAgentLabel(agent)
  return `${label} · ${t('components.integrations.statusUnavailable', 'Unavailable')}`
}

/** Picker label for a saved launch agent this build can't run; undefined keeps the usual one. */
export function unavailableLaunchAgentLabel(
  agent: TuiAgent | null,
  t: Translate = translate
): string | undefined {
  return agent && !isCustomSupportedAgent(agent) ? agentUnavailableLabel(agent, t) : undefined
}

export function getSourceControlActionAgentWarningText(
  actionId: AiActionId,
  selectedAgent: TuiAgent | CustomAgentId | null | undefined,
  t: Translate = translate
): string | null {
  if (!isAiTextActionId(actionId)) {
    // Nothing starts until another agent is picked.
    return selectedAgent &&
      !isCustomAgentId(selectedAgent) &&
      !isCustomSupportedAgent(selectedAgent)
      ? agentUnavailableLabel(selectedAgent, t)
      : null
  }

  if (selectedAgent) {
    if (textGenerationAgentIds(actionId).has(selectedAgent)) {
      return null
    }
    const agentLabel = isCustomAgentId(selectedAgent)
      ? t(
          'auto.components.settings.source.control.action.recipe.options.customCommand',
          'Custom command'
        )
      : getAgentLabel(selectedAgent)
    return t(
      'auto.components.settings.source.control.action.recipe.options.unsupportedSavedAgent',
      '{{value0}} cannot run this text-generation recipe. Pick one of the supported agents below.',
      { value0: agentLabel }
    )
  }

  return null
}
