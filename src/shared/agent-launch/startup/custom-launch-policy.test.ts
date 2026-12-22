import { expect, it } from 'vitest'
import { pickTuiAgent } from '../catalog/tui-agent-selection'
import { resolveQuickWorkspaceAgentSelection } from '../catalog/quick-workspace-agent-selection'
import { buildAgentDraftLaunchPlan, buildAgentStartupPlan } from './tui-agent-startup'
import { buildAgentResumeStartupPlan } from './tui-agent-resume-startup'
import {
  agentForksConversations,
  agentForksThroughChat,
  getAgentForkArgv
} from './agent-resume-argv'
import { buildAiVaultRemoteResumeStartup } from '../../ai-vault/resume/ai-vault-resume-host-startup'
import {
  buildAiVaultForkStartup,
  buildAiVaultLocalResumeStartup
} from '../../ai-vault/resume/ai-vault-resume-startup'

it('does not auto-pick another agent for a saved retired workspace choice', () => {
  expect(pickTuiAgent('pi', ['claude'])).toBeNull()
  expect(pickTuiAgent(null, ['pi', 'claude'])).toBe('claude')
  expect(
    resolveQuickWorkspaceAgentSelection({
      quickAgentOverride: 'pi',
      preferredQuickAgent: 'claude',
      detectedAgentIds: ['claude']
    })
  ).toEqual({ quickAgent: null, quickAgentOverride: 'pi' })
})

it('blocks fresh, draft, recorded, remote and forked launches without discarding historical handles', () => {
  const saved = { agent: 'pi', platform: 'linux', cmdOverrides: { pi: 'my-pi' } } as const
  const providerSession = {
    key: 'session_id',
    id: 'old',
    transcriptPath: '/tmp/old.jsonl'
  } as const
  expect(buildAgentStartupPlan({ ...saved, prompt: 'hello' })).toBeNull()
  expect(buildAgentDraftLaunchPlan({ ...saved, draft: 'hello' })).toBeNull()
  expect(
    buildAgentResumeStartupPlan({ ...saved, providerSession, agentCommand: 'my-pi' })
  ).toBeNull()
  expect(getAgentForkArgv('pi', providerSession)).toBeNull()
  expect(agentForksConversations('pi')).toBe(false)
  expect(agentForksThroughChat('opencode2')).toBe(false)
  const session = {
    agent: 'pi',
    sessionId: 'old',
    filePath: providerSession.transcriptPath,
    cwd: null,
    codexHome: null,
    executionHostId: 'runtime:old',
    resumeCommand: 'pi --resume old'
  } as const
  const args = {
    session,
    settings: null,
    host: { platform: 'linux', codexHome: null, liveShell: undefined }
  } as const
  expect(buildAiVaultRemoteResumeStartup(session, undefined)).toBeNull()
  expect(buildAiVaultForkStartup(args)).toBeNull()
  expect(() => buildAiVaultLocalResumeStartup({ ...args, embedCwd: false })).toThrow('unavailable')
})

it('keeps supported command overrides for new and forked sessions', () => {
  const input = { agent: 'codex', platform: 'linux', cmdOverrides: { codex: 'my-codex' } } as const
  expect(buildAgentStartupPlan({ ...input, prompt: 'hello' })?.launchCommand).toContain('my-codex')
  expect(
    buildAgentResumeStartupPlan({
      ...input,
      providerSession: { key: 'session_id', id: 'thread' },
      fork: true
    })?.launchCommand
  ).toContain('my-codex')
})
