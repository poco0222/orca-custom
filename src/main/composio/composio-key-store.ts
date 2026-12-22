// The owner's Composio project key, encrypted in ~/.orca on the host that runs the bots.
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { createEncryptedApiKeyFileStore } from '../credentials/encrypted-api-key-file-store'

const store = createEncryptedApiKeyFileStore({
  fileName: 'composio-api-key.enc',
  envelopePrefix: 'orca-composio-api-key:v1:',
  providerLabel: 'Composio',
  logScope: 'composio'
})

/** For orcad's migration, which seals a key a headless server saved in plaintext. */
export const composioKeyEnvelopeFile = store.envelopeFile

/** Legacy ingress hooks must never fall back to running their receiving bot. */
export async function retiredIngressHooks(): Promise<ReadonlySet<string>> {
  const path = join(dirname(composioKeyEnvelopeFile().path), 'composio-events.json')
  try {
    const file = z.object({ projects: z.record(z.string(), z.unknown()) })
    const { projects } = file.parse(JSON.parse(await readFile(path, 'utf8')))
    const hooks = new Set<string>()
    for (const project of Object.values(projects)) {
      const parsed = z.object({ hookId: z.string() }).safeParse(project)
      if (parsed.success) {
        hooks.add(parsed.data.hookId)
      }
    }
    return hooks
  } catch {
    return new Set()
  }
}
