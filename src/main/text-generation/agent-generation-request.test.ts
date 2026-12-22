import { describe, expect, it } from 'vitest'
import type { ResolvedSourceControlAiGenerationParams } from '../../shared/source-control/ai/source-control-ai-operation-resolution'
import { planCommitMessageGeneration } from '../../shared/source-control/ai/generation/commit-message-plan'
import { cursorUnsupportedTrustRetryPlan } from './failures/cursor-unsupported-trust-retry'
import { finalizeFromAgentOutput } from './failures/source-control-agent-failure'
import { getDefaultSourceControlAiSettings } from '../../shared/source-control/ai/settings/source-control-ai-settings'
import { resolveCommitMessageSettings } from './commit-message-text-generation'
import { generateDictationCleanup } from './requests/dictation-cleanup-generation-request'
import { runGenerationRequest } from './agent-generation-request'
import type { CommitMessageGenerationTarget } from './source-control-text-generation-types'

// Mirrors the published CLIs' commander errors (2.0.42 checks choices before unknown options).
function preEffortClaude(options: { hasDontAsk: boolean; rejectsSessionFlag?: boolean }) {
  const calls: string[][] = []
  const target: CommitMessageGenerationTarget = {
    kind: 'remote',
    cwd: '/repo',
    missingBinaryLocation: 'remote host',
    execute: async (plan) => {
      calls.push(plan.args)
      const refusal =
        !options.hasDontAsk && plan.args.includes('dontAsk')
          ? "error: option '--permission-mode <mode>' argument 'dontAsk' is invalid. Allowed choices are acceptEdits, bypassPermissions, default, plan."
          : options.rejectsSessionFlag && plan.args[1] === '--no-session-persistence'
            ? "error: unknown option '--no-session-persistence'"
            : plan.args.includes('--effort')
              ? "error: unknown option '--effort'"
              : null
      return refusal
        ? { stdout: '', stderr: refusal, exitCode: 1, timedOut: false }
        : { stdout: 'Add probe.txt', stderr: '', exitCode: 0, timedOut: false }
    }
  }
  return { calls, target }
}

function generate(
  target: CommitMessageGenerationTarget,
  params: Partial<ResolvedSourceControlAiGenerationParams> = { thinkingLevel: 'low' }
) {
  return runGenerationRequest({
    params: { agentId: 'claude', model: 'sonnet', ...params },
    prompt: 'Write a commit message.',
    target,
    operation: 'commit-message',
    spawnAgent: () => {
      throw new Error('remote targets never spawn locally')
    }
  })
}

describe('runGenerationRequest on Claude CLIs before --effort', () => {
  it('retries once without --effort on 2.0.63-2.1.37', async () => {
    const cli = preEffortClaude({ hasDontAsk: true })
    const result = await generate(cli.target)
    expect(result).toMatchObject({ success: true, rawOutput: 'Add probe.txt' })
    expect(cli.calls.map((args) => args.includes('--effort'))).toEqual([true, false])
  })

  it('steps down for dontAsk, the session flag and then --effort on 1.0.69-2.0.42, keeping a literal user value', async () => {
    const cli = preEffortClaude({ hasDontAsk: false, rejectsSessionFlag: true })
    const result = await generate(cli.target, {
      thinkingLevel: 'low',
      agentArgs: '--append-system-prompt "--no-session-persistence"'
    })
    expect(result).toMatchObject({ success: true, rawOutput: 'Add probe.txt' })
    expect(
      cli.calls.map((args) => [
        args.includes('dontAsk'),
        args[1] === '--no-session-persistence',
        args.includes('--effort'),
        args[args.indexOf('--append-system-prompt') + 1]
      ])
    ).toEqual([
      [true, true, true, '--no-session-persistence'],
      [false, true, true, '--no-session-persistence'],
      [false, false, true, '--no-session-persistence'],
      [false, false, false, '--no-session-persistence']
    ])
  })

  it('does not retry when only the user passed --effort', async () => {
    const cli = preEffortClaude({ hasDontAsk: true })
    const result = await generate(cli.target, { agentArgs: '--effort high' })
    expect(result).toMatchObject({
      success: false,
      error: expect.stringContaining("unknown option '--effort'")
    })
    expect(cli.calls).toHaveLength(1)
  })
})

it.each(['cursor', 'opencode2', 'copilot', 'custom'] as const)(
  'refuses %s before sending a prompt to an older remote host',
  async (agentId) => {
    const cli = preEffortClaude({ hasDontAsk: true })
    const result = await generate(cli.target, {
      agentId,
      model: 'auto',
      agentCommandOverride: 'my-wrapper',
      customAgentCommand: 'my-wrapper'
    })
    expect(result).toMatchObject({ success: false, error: expect.stringContaining('unavailable') })
    expect(cli.calls).toHaveLength(0)
  }
)

describe('legacy Cursor protocol fixtures', () => {
  const cursor = { agentId: 'cursor', model: 'auto' } as const
  const failure = {
    label: 'Cursor',
    exitCode: 1,
    stdout: '',
    stderr: "error: unknown option '--trust'"
  }

  it('only drops an unsupported --trust flag when the user did not also set it', () => {
    for (const agentArgs of [undefined, '--trust']) {
      const planned = planCommitMessageGeneration(
        { ...cursor, agentArgs },
        'Write a commit message.'
      )
      if (!planned.ok) {
        throw new Error(planned.error)
      }
      const retry = cursorUnsupportedTrustRetryPlan(planned.plan, failure)
      if (agentArgs) {
        expect(retry).toBeNull()
      } else {
        expect(planned.plan.args).toContain('--trust')
        expect(retry?.args).toEqual(planned.plan.args.filter((arg) => arg !== '--trust'))
      }
    }
  })

  it('reads the branch name following a model-routing notice', () => {
    const result = finalizeFromAgentOutput({
      label: 'Cursor',
      operation: 'branch-name',
      outputFormat: 'cursor-text',
      stdout: '> Auto routed to Claude Haiku 5.5\n\nfix-chat-autonaming\n',
      stderr: '',
      code: 0
    })
    expect(result).toMatchObject({ success: true, rawOutput: 'fix-chat-autonaming' })
  })
})

it('refuses a saved custom dictation command before generation', () => {
  const settings = resolveCommitMessageSettings(
    {
      sourceControlAi: {
        ...getDefaultSourceControlAiSettings(),
        agentId: 'custom',
        customAgentCommand: 'my-wrapper'
      }
    },
    undefined,
    'dictationCleanup'
  )
  expect(settings).toMatchObject({ ok: false, error: expect.stringContaining('unavailable') })
})

it('resolves a supported dictation agent and returns the cleaned text', async () => {
  const settings = resolveCommitMessageSettings(
    { sourceControlAi: { ...getDefaultSourceControlAiSettings(), agentId: 'claude' } },
    undefined,
    'dictationCleanup'
  )
  if (!settings.ok) {
    throw new Error(settings.error)
  }
  expect(settings.params.agentId).toBe('claude')
  const cli = preEffortClaude({ hasDontAsk: true })
  const result = await generateDictationCleanup({
    text: 'add probe dot txt',
    voice: undefined,
    terms: [],
    params: settings.params,
    target: cli.target
  })
  expect(result).toMatchObject({ success: true, text: 'Add probe.txt' })
})

describe('runGenerationRequest on a pre-dontAsk Claude CLI under an enterprise MCP config', () => {
  function enterpriseOldClaude() {
    const calls: string[][] = []
    const target: CommitMessageGenerationTarget = {
      kind: 'remote',
      cwd: '/repo',
      missingBinaryLocation: 'remote host',
      execute: async (plan) => {
        calls.push(plan.args)
        const refusal = plan.args.includes('--strict-mcp-config')
          ? 'You cannot use --strict-mcp-config when an enterprise MCP config is present'
          : plan.args.includes('dontAsk')
            ? "error: option '--permission-mode <mode>' argument 'dontAsk' is invalid."
            : null
        return refusal
          ? { stdout: '', stderr: refusal, exitCode: 1, timedOut: false }
          : { stdout: 'Cleaned.', stderr: '', exitCode: 0, timedOut: false }
      }
    }
    return { calls, target }
  }

  it('stops tool-free dictation cleanup with a coded failure instead of loading MCP tools', async () => {
    const cli = enterpriseOldClaude()
    const result = await runGenerationRequest({
      params: { agentId: 'claude', model: 'haiku' },
      prompt: 'Clean this up.',
      target: cli.target,
      operation: 'dictation-cleanup',
      spawnAgent: () => {
        throw new Error('remote targets never spawn locally')
      }
    })
    expect(result).toMatchObject({ success: false, errorCode: 'claudeCliCannotRunToolFree' })
    expect(cli.calls).toHaveLength(2)
  })

  it('runs other operations on the legacy tool policy', async () => {
    const cli = enterpriseOldClaude()
    const result = await generate(cli.target, {})
    expect(result).toMatchObject({ success: true, rawOutput: 'Cleaned.' })
    expect(cli.calls).toHaveLength(3)
  })
})
