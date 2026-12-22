import { isCustomSupportedAgent } from '../../../../../shared/agent-launch/custom-supported-agents'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { CommitMessageAgentChoice } from '../../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import { hasActionAgentRecipe } from '../../../../../shared/source-control/ai/recipes/source-control-ai-command-template'
import type { AiTextActionId } from '../../../../../shared/source-control/ai/recipes/source-control-ai-actions'
import { isGlobalAiTextAction } from '../../../../../shared/source-control/ai/recipes/source-control-ai-actions'
import { normalizeRepoSourceControlAiOverrides } from '../../../../../shared/source-control/ai/settings/source-control-ai-repo-settings'
import { normalizeSourceControlAiSettings } from '../../../../../shared/source-control/ai/settings/source-control-ai-settings'
import { resolveActionRecipeForTextOperation } from '../../../../../shared/source-control/ai/source-control-ai-operation-policy'
import type { SourceControlAiSettingsInput } from '../../../../../shared/source-control/ai/source-control-ai-operation-resolution'

type SavedTextSettings = Pick<SourceControlAiSettingsInput, 'sourceControlAi' | 'commitMessageAi'>

export type UnavailableTextRecipe = {
  agentId: CommitMessageAgentChoice
  commandInputTemplate: string
  agentArgs?: string
}

/** The saved recipe of a text action whose agent this build can't run, or null. The action's own
 *  agent wins over the shared one, as generation reads them. */
export function savedUnavailableTextRecipe(
  settings: SavedTextSettings,
  repo: Pick<Repo, 'sourceControlAi'> | null | undefined,
  operation: AiTextActionId
): UnavailableTextRecipe | null {
  const source = normalizeSourceControlAiSettings(
    settings.sourceControlAi,
    settings.commitMessageAi
  )
  const repoAi = isGlobalAiTextAction(operation)
    ? null
    : normalizeRepoSourceControlAiOverrides(repo?.sourceControlAi)
  const recipe = resolveActionRecipeForTextOperation(source, repoAi, operation)
  const agentId = hasActionAgentRecipe(recipe) ? recipe.agentId : source.agentId
  return agentId && !isCustomSupportedAgent(agentId) ? { ...recipe, agentId } : null
}

export function savedUnavailableTextAgent(
  ...args: Parameters<typeof savedUnavailableTextRecipe>
): CommitMessageAgentChoice | null {
  return savedUnavailableTextRecipe(...args)?.agentId ?? null
}
