import { afterEach, expect, it, vi } from 'vitest'
import { RuntimeClient } from '../../runtime/client'
import { parseArgs } from '../../arguments/args'
import { ORCHESTRATION_QUESTION_HANDLER } from './question-handler'

const exitCode = process.exitCode
afterEach(() => {
  process.exitCode = exitCode
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it.each([[], ['--json'], ['--full'], ['--full', '--json']].map((args) => ({ args })))(
  'keeps ask authorization out of timeout output $args',
  async ({ args }) => {
    vi.stubEnv('ORCA_AGENT_SESSION_ID', undefined)
    const client = new RuntimeClient('/tmp/orca-unused', 1000, 'synthetic', null)
    vi.spyOn(client, 'call').mockResolvedValue({
      ok: true,
      id: 'id',
      _meta: { runtimeId: 'host' },
      result: { timedOut: true, messageId: 'q123', answer: null, threadId: 'q123', timeoutMs: 3456 }
    })
    const { flags } = parseArgs([
      'orchestration',
      'ask',
      '--from',
      'term_1',
      '--resume',
      'q123',
      '--dispatch-capability=private-grant',
      '--pairing-code',
      'private-code',
      ...args
    ])
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    await ORCHESTRATION_QUESTION_HANDLER['orchestration ask']({
      client,
      cwd: '/',
      flags,
      json: flags.has('json')
    })
    const output = JSON.stringify([log.mock.calls, err.mock.calls])
    expect(output).not.toMatch(/private-grant|private-code/)
    expect(output).toContain('q123')
    if (!flags.has('full') || !flags.has('json')) {
      expect(output).toContain('--dispatch-capability')
      expect(output).toContain('--pairing-code')
      expect(output).toContain('3456')
    }
  }
)
