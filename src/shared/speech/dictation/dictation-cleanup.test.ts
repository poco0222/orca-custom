import { describe, expect, it } from 'vitest'
import { resolveSourceControlAiForOperation } from '../../source-control/ai/source-control-ai-operation-resolution'
import { normalizeSourceControlAiSettings } from '../../source-control/ai/settings/source-control-ai-settings'
import {
  activeDictationCorrectionWord,
  isDictationCleanupOn,
  dictationCleanupUsesCustomCommand,
  resolveDictationCleanupAgent
} from './dictation-cleanup'

function settingsWith(
  dictationCleanup: { agentId?: 'claude' | 'custom' | null } | undefined,
  customAgentCommand = 'ollama run llama3.1 {prompt}'
) {
  return {
    defaultTuiAgent: 'claude' as const,
    sourceControlAi: {
      ...normalizeSourceControlAiSettings(undefined),
      agentId: 'custom' as const,
      customAgentCommand,
      ...(dictationCleanup ? { actions: { dictationCleanup } } : {})
    }
  }
}

describe('dictationCleanupUsesCustomCommand', () => {
  it.each([undefined, { agentId: 'custom' as const }])(
    'keeps a saved custom command but disables cleanup and its cue for recipe %j',
    (recipe) => {
      const settings = {
        ...settingsWith(recipe),
        voice: { aiCleanup: true, aiCleanupConsentAgent: 'custom', dictationCorrectionWord: 'undo' }
      }
      const saved = structuredClone(settings)
      expect(dictationCleanupUsesCustomCommand(settings)).toBe(true)
      expect(resolveDictationCleanupAgent(settings)).toBeNull()
      expect(isDictationCleanupOn(settings)).toBe(false)
      expect(activeDictationCorrectionWord(settings)).toBe('')
      expect(settings).toEqual(saved)
    }
  )

  it.each([null, 'claude'] as const)(
    'keeps a supported command override and requires matching consent for %j',
    (agentId) => {
      const settings = {
        ...settingsWith({ agentId }),
        agentCmdOverrides: { claude: 'my-claude' },
        voice: { aiCleanup: true, aiCleanupConsentAgent: 'custom', dictationCorrectionWord: 'undo' }
      }
      expect(isDictationCleanupOn(settings)).toBe(false)
      settings.voice.aiCleanupConsentAgent = 'claude'
      expect(isDictationCleanupOn(settings)).toBe(true)
      expect(activeDictationCorrectionWord(settings)).toBe('undo')
      expect(
        resolveSourceControlAiForOperation({ settings, operation: 'dictationCleanup' })
      ).toMatchObject({
        ok: true,
        value: { params: { agentId: 'claude', agentCommandOverride: 'my-claude' } }
      })
    }
  )

  it('stays on Custom command while the command is still empty', () => {
    const settings = settingsWith({ agentId: 'custom' }, '')
    expect(dictationCleanupUsesCustomCommand(settings)).toBe(true)
    expect(resolveDictationCleanupAgent(settings)).toBeNull()
  })

  it('treats an explicit default agent as not the Custom command, like the resolver', () => {
    const settings = settingsWith({ agentId: null })
    expect(dictationCleanupUsesCustomCommand(settings)).toBe(false)
    expect(resolveDictationCleanupAgent(settings)).toBe('claude')
  })

  it('is false when cleanup picks a TUI agent', () => {
    expect(dictationCleanupUsesCustomCommand(settingsWith({ agentId: 'claude' }))).toBe(false)
  })
})
