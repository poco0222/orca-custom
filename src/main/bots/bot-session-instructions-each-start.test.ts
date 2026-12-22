import { describe, expect, it } from 'vitest'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { STRUCTURED_AGENT_RUNTIME_METADATA } from '../runtime/agent-session/installation/structured-agent-runtime-metadata'
import { botSessionInstructions } from './bot-session-instructions'
import type { BotTurnContext } from './bot-turn-context'

describe('standing instructions on every start', () => {
  it('is declared by each agent as its delivery behaves', () => {
    const declared = Object.fromEntries(
      STRUCTURED_AGENT_RUNTIME_METADATA.map(({ definition }) => [
        definition.agent,
        definition.instructionsEachStart
      ])
    )
    expect(declared).toEqual({
      claude: false,
      codex: false,
      grok: false,
      antigravity: false,
      gemini: true,
      dsh: true
    })
  })

  it('makes a reopened chat count as given its Tools and Rules only when its agent declares it', async () => {
    const bot = { id: 'b1', name: 'Scout', agent: 'gemini' as const, folderWorkspaceId: 'home' }
    const launchedWith = async (instructionsEachStart: boolean) => {
      const launched: Parameters<BotTurnContext['launched']>[] = []
      await botSessionInstructions(
        {
          launched: (...args) => launched.push(args),
          linkedSkillsLaunched: () => {}
        },
        [bot],
        {
          sessionId: 's1',
          provider: 'gemini',
          instructionsKey: 'recorded-key',
          forkedFrom: undefined,
          location: { workspaceId: folderWorkspaceKey('home') },
          providerHandleChain: [{ nativeId: 'gemini-session' }],
          instructionsEachStart
        },
        '/bots/scout',
        null,
        { readText: async () => null }
      )
      const [, , , , startsFresh, rules] = launched[0]
      return { startsFresh, delivered: rules.delivered, rebuilt: rules.rebuilt }
    }
    expect(await launchedWith(true)).toEqual({ startsFresh: true, delivered: true, rebuilt: true })
    expect(await launchedWith(false)).toEqual({
      startsFresh: false,
      delivered: false,
      rebuilt: false
    })
  })
})
