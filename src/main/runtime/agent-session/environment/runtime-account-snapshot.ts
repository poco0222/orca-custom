import type { AccountsSnapshot, RuntimeAccountServices } from './runtime-account-services'

export type RuntimeAccountsStreamSnapshot = {
  snapshot: AccountsSnapshot
  generations: readonly [number, number]
  usageRevision: number
}

export async function readRuntimeAccountsSnapshot(
  services: RuntimeAccountServices
): Promise<RuntimeAccountsStreamSnapshot> {
  const { claudeAccounts, codexAccounts, rateLimits } = services
  let revision = 0
  const changed = (): void => {
    revision++
  }
  const unsubscribers = [claudeAccounts, codexAccounts].map((accounts) =>
    accounts.onAccountRenamed(changed)
  )
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const beforeRevision = revision
      const generations = rateLimits.getAccountRefreshGenerations()
      const accounts = {
        claude: await claudeAccounts.listAccountsAsync(),
        codex: await codexAccounts.listAccounts()
      }
      const { rateLimits: usage, usageRevision } = await rateLimits.getStateForAccountStream()
      const currentGenerations = rateLimits.getAccountRefreshGenerations()
      if (
        beforeRevision === revision &&
        generations.every((generation, index) => generation === currentGenerations[index])
      ) {
        return { snapshot: { ...accounts, rateLimits: usage }, generations, usageRevision }
      }
    }
    throw new Error('Accounts changed while reading the snapshot. Try again.')
  } finally {
    unsubscribers.forEach((unsubscribe) => unsubscribe())
  }
}
