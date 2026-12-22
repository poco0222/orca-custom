import { defineFixture } from '../../../component-fixtures/component-fixture'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { CommitMessageAgentChoice } from '../../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import { SourceControlTextGenerationDialog } from '../../right-sidebar/source-control/ai/text-generation-dialog'
import { RepositorySourceControlAiSection } from '../repository/source-control/RepositorySourceControlAiSection'
import { CommitMessageAiPane } from './CommitMessageAiPane'
import { SourceControlActionRecipeRow } from './SourceControlActionRecipeRow'

const DETECTED = { host: ['claude' as const, 'codex' as const, 'gemini' as const] }

function savedSettings(agentId: CommitMessageAgentChoice | null) {
  const settings = getDefaultSettings('/tmp/orca-fixture')
  settings.sourceControlAi = {
    ...settings.sourceControlAi!,
    enabled: true,
    agentId,
    customAgentCommand: 'my-tool {prompt}',
    actions: { fixChecks: { agentId: 'opencode' } }
  }
  return settings
}

const REPO: Repo = {
  id: 'fixture-repo',
  path: '/tmp/fixture-repo',
  displayName: 'fixture-repo',
  badgeColor: '#888888',
  addedAt: 0,
  sourceControlAi: { actionOverrides: { pullRequest: { agentId: 'custom' } } }
}

/** Settings saved with agents this build no longer runs: rows name them and ask for another. */
export const globalSettings = defineFixture({
  width: 760,
  store: { settings: savedSettings('kimi'), localDetectedAgentIdsByContext: DETECTED },
  render: () => (
    <TooltipProvider>
      <CommitMessageAiPane settings={savedSettings('kimi')} updateSettings={() => {}} />
    </TooltipProvider>
  )
})

export const repositorySettings = defineFixture({
  width: 760,
  store: {
    settings: savedSettings('kimi'),
    repos: [REPO],
    localDetectedAgentIdsByContext: DETECTED
  },
  render: () => (
    <TooltipProvider>
      <RepositorySourceControlAiSection repo={REPO} updateRepo={() => {}} />
    </TooltipProvider>
  )
})

export const generationDialog = defineFixture({
  width: 760,
  store: { settings: savedSettings('kimi'), localDetectedAgentIdsByContext: DETECTED },
  render: () => (
    <TooltipProvider>
      <div className="h-[640px]">
        <SourceControlTextGenerationDialog
          open
          actionId="commitMessage"
          title="Generate Commit Message"
          description="Choose the agent and command template for this run."
          generateLabel="Generate"
          settings={savedSettings('kimi')}
          discoveryHostKey="local"
          onGenerate={() => {}}
          onOpenChange={() => {}}
          onSaveDefaults={() => {}}
        />
      </div>
    </TooltipProvider>
  )
})

const LAUNCH_DRAFT = { agentArgs: '', commandInputTemplate: '{basePrompt}' }

/** A launch action saved with a removed agent, with its menu open. */
export const launchActionMenu = defineFixture({
  width: 720,
  store: { settings: savedSettings(null), localDetectedAgentIdsByContext: DETECTED },
  render: () => (
    <TooltipProvider>
      <div className="h-[560px] p-4">
        <SourceControlActionRecipeRow
          actionId="fixChecks"
          selectedAgent="opencode"
          draftValue={LAUNCH_DRAFT}
          baseValue={LAUNCH_DRAFT}
          isSavingTemplate={false}
          hasUnsavedChanges={false}
          onAgentArgsChange={() => {}}
          onAgentChange={() => {}}
          onTemplateChange={() => {}}
          onAppendVariable={() => {}}
          onDiscard={() => {}}
          onSave={() => {}}
        />
      </div>
    </TooltipProvider>
  ),
  interact: async (frame) => {
    await new Promise((resolve) => setTimeout(resolve, 300))
    const trigger = [...frame.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('OpenCode')
    )
    trigger?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
})
