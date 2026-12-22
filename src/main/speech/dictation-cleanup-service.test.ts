import { expect, it, vi } from 'vitest'
import { getDefaultVoiceSettings } from '../../shared/orca-profiles/constants'
import { getDefaultSourceControlAiSettings } from '../../shared/source-control/ai/settings/source-control-ai-settings'
import { dictationTextSettingsFor } from '../../shared/speech/dictation/dictation-cleanup'
import { cleanUpDictatedText } from './dictation-cleanup-service'

it.each(['inherited', 'explicit'])(
  'keeps %s historical custom cleanup off before preparing a request',
  async (choice) => {
    const settings = {
      defaultTuiAgent: 'claude' as const,
      sourceControlAi: {
        ...getDefaultSourceControlAiSettings(),
        agentId: choice === 'inherited' ? ('custom' as const) : ('claude' as const),
        customAgentCommand: 'old-tool {prompt}',
        ...(choice === 'explicit'
          ? { actions: { dictationCleanup: { agentId: 'custom' as const } } }
          : {})
      },
      voice: {
        ...getDefaultVoiceSettings(),
        enabled: true,
        aiCleanup: true,
        aiCleanupConsentAgent: 'custom',
        dictationCorrectionWord: 'undo'
      }
    }
    const getAgentEnvResolvers = vi.fn(() => {
      throw new Error('unexpected agent preparation')
    })
    expect(dictationTextSettingsFor(settings)?.correctionWord).toBeUndefined()
    await expect(
      cleanUpDictatedText(
        { text: 'keep undo', terms: [] },
        { getSettings: () => settings, getAgentEnvResolvers }
      )
    ).resolves.toEqual({ status: 'off' })
    expect(getAgentEnvResolvers).not.toHaveBeenCalled()
  }
)
