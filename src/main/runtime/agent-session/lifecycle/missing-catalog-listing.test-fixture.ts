import { vi } from 'vitest'
import * as runner from '../../../native-chat/agent-model-catalog/agent-model-catalog-probe-runner'

// Keep launch resolution and catalog failure caching intact without starting a real supervisor.
export function stubMissingCatalogListing(command: string): void {
  const run = runner.runAgentModelCatalogListing
  vi.spyOn(runner, 'runAgentModelCatalogListing').mockImplementation((launch, options) => {
    if (launch.command === command) {
      return Promise.reject(new runner.AgentModelCatalogProbeError('ENOENT', 'spawn', true))
    }
    return run(launch, options)
  })
}
