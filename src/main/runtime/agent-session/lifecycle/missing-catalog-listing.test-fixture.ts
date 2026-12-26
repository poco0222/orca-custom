import { vi } from 'vitest'
import * as runner from '../../../native-chat/agent-model-catalog/agent-model-catalog-probe-runner'

// Capture before any test installs the spy, even if a previous teardown failed.
const run = runner.runAgentModelCatalogListing

// Claude lists through the shared runner. Only intercept this test's missing executable.
export function stubMissingCatalogListing(command: string): void {
  vi.spyOn(runner, 'runAgentModelCatalogListing').mockImplementation((launch, options) => {
    if (launch.command === command) {
      return Promise.reject(new runner.AgentModelCatalogProbeError('ENOENT', 'spawn', true))
    }
    return run(launch, options)
  })
}

// Codex uses a dedicated app-server session. Reject at launch so the probe classifies the error.
export function missingCatalogCommands(command: string) {
  const missing = () => ({ command, prefixArgs: [] })
  return {
    resolveClaudeCommand: missing,
    resolveCodexCommand: missing,
    runCodexCatalogSession: () =>
      Promise.reject(Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT', path: command }))
  }
}
