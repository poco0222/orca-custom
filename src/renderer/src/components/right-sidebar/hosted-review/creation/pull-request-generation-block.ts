import { agentUnavailableLabel } from '@/components/settings/source-control/source-control-action-recipe-options'
import { textGenerationErrorText } from '@/lib/text-generation/text-generation-error-copy'
import type { Translate } from '@/i18n/use-translate'
import type { CommitMessageAgentChoice } from '../../../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import type { ResolveSourceControlAiResult } from '../../../../../../shared/source-control/ai/source-control-ai-operation-resolution'

type PullRequestGenerationBlock = {
  reason: string | undefined
  /** Only the saved agent stops generation, so another agent can still be picked for it. */
  needsSupportedAgent: boolean
}

/** Why review details can't be generated now, if anything stops it. */
export function pullRequestGenerationBlock(
  input: {
    submitting: boolean
    base: string
    resolved: ResolveSourceControlAiResult | null
    /** The saved agent when this build can't run it. */
    unavailableAgent: CommitMessageAgentChoice | null
  },
  t: Translate
): PullRequestGenerationBlock {
  const { resolved, unavailableAgent } = input
  const blocked = (reason: string): PullRequestGenerationBlock => ({
    reason,
    needsSupportedAgent: false
  })
  if (input.submitting) {
    return blocked(
      t(
        'auto.components.right.sidebar.CreatePullRequest.createInProgress',
        'Create PR in progress...'
      )
    )
  }
  if (!unavailableAgent && !resolved?.ok) {
    return blocked(
      resolved
        ? textGenerationErrorText(resolved)
        : t(
            'sourceControl.textGeneration.enableSourceControlAi',
            'Enable Source Control AI in Settings -> Git.'
          )
    )
  }
  if (!input.base.trim()) {
    return blocked(
      t('sourceControl.textGeneration.chooseBaseBranch', 'Choose a base branch before generating.')
    )
  }
  if (!unavailableAgent) {
    return { reason: undefined, needsSupportedAgent: false }
  }
  const pickAgent = t(
    'auto.components.right.sidebar.source.control.commit.area.1ea9ba37aa',
    'Pick an agent in Settings -> Git -> Source Control AI.'
  )
  return {
    reason: `${agentUnavailableLabel(unavailableAgent, t)}. ${pickAgent}`,
    needsSupportedAgent: true
  }
}
