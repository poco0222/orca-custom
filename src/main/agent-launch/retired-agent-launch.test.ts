import { describe, expect, it, vi } from 'vitest'
import { customAgentOrder } from '../../shared/agent-launch/custom-supported-agents'
import { KNOWN_TUI_AGENT_DETECTION_COMMANDS } from '../../shared/agent-launch/catalog/tui-agent-detection-commands'
import {
  isTuiAgentEnabled,
  pickTuiAgent
} from '../../shared/agent-launch/catalog/tui-agent-selection'
import { BotSchema } from '../../shared/bots/bot-record-schemas'
import { makeTestBot } from '../bots/bot.test-fixture'
import { structuredAgentRuntimeMetadata } from '../runtime/agent-session/installation/structured-agent-runtime-metadata'
import { structuredAgentLaunchAdmission } from '../runtime/agent-session/launch/structured-agent-launch-support'
import { requireStructuredLaunchAgent } from '../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-gate'
import type { RpcContext } from '../runtime/rpc/core'
import { assertTerminalLaunchAdmissible } from './agent-launch-surface-factories'

// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the gate reads only the caller for a desktop.
const desktop = { caller: { kind: 'desktop' }, runtime: {} } as unknown as RpcContext

describe('an agent this build retired, saved as Pi', () => {
  it('still reads from an old bot record', () => {
    expect(BotSchema.parse(makeTestBot({ agent: 'pi' })).agent).toBe('pi')
  })

  it('is never detected, enabled or picked', () => {
    expect(KNOWN_TUI_AGENT_DETECTION_COMMANDS.some(({ id }) => id === 'pi')).toBe(false)
    expect(isTuiAgentEnabled('pi')).toBe(false)
    expect(pickTuiAgent('pi', ['pi'])).toBeNull()
    expect(pickTuiAgent(null, ['pi'])).toBeNull()
  })

  it.each(['terminal', 'structured'] as const)('is refused a %s launch', (mode) => {
    expect(() =>
      assertTerminalLaunchAdmissible(
        { agent: 'pi', target: { kind: 'existing', worktree: 'id:test' } },
        mode
      )
    ).toThrow('unsupported in this build')
  })

  it('has no chat runtime a bot could start, and probes nothing to say so', async () => {
    expect(structuredAgentRuntimeMetadata('pi')).toBeNull()
    expect(() => requireStructuredLaunchAgent(desktop, 'pi')).toThrow()
    const cwd = vi.fn(async () => '/tmp')
    await expect(
      structuredAgentLaunchAdmission(
        'pi',
        cwd,
        {
          requireStore() {
            throw new Error('unexpected store probe')
          }
        },
        true
      )
    ).resolves.toEqual({
      supported: false
    })
    expect(cwd).not.toHaveBeenCalled()
  })
})

it.each(customAgentOrder.filter((agent) => agent !== 'claude-agent-teams'))(
  'keeps a chat runtime for %s',
  (agent) => {
    expect(structuredAgentRuntimeMetadata(agent)).not.toBeNull()
    expect(() => requireStructuredLaunchAgent(desktop, agent)).not.toThrow()
  }
)
