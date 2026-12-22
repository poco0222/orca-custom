import { useAppStore } from '@/store'
import { appStoreActions } from '@/store/actions'

export type RetiredCredentialKind = 'apiKey' | 'sessionCookie'

export type RetiredCredential = {
  id: string
  provider: string
  kind: RetiredCredentialKind
}

type RetiredCredentialSource = RetiredCredential & {
  isSaved: () => Promise<boolean>
  /** Resolves to whether one is still saved afterwards. */
  clear: () => Promise<boolean>
}

const ZCODE = 'ZCode (GLM Coding Plan)'
const OPENCODE_GO = 'OpenCode Go'

/**
 * A sealed cookie that can't be opened reads as empty in settings, so the host is asked too. Hosts
 * from before that answer existed leave the field out; settings are all there is to go on then.
 */
async function openCodeCookieSaved(): Promise<boolean> {
  if (useAppStore.getState().settings?.opencodeSessionCookie) {
    return true
  }
  const status = await window.api.opencodeGoCredentials.getStatus()
  return status.sessionCookieConfigured === true
}

/** Every credential a retired provider could have left on this computer. Only presence is read. */
const SOURCES: readonly RetiredCredentialSource[] = [
  {
    id: 'minimax-api-key',
    provider: 'MiniMax',
    kind: 'apiKey',
    isSaved: async () => (await window.api.minimaxCredentials.getStatus()).apiKeyConfigured,
    clear: async () => (await window.api.minimaxCredentials.clearApiKey()).apiKeyConfigured
  },
  {
    id: 'minimax-session-cookie',
    provider: 'MiniMax',
    kind: 'sessionCookie',
    isSaved: async () => (await window.api.minimaxCredentials.getStatus()).cookieConfigured,
    clear: async () => (await window.api.minimaxCredentials.clearCookie()).cookieConfigured
  },
  {
    id: 'zcode-api-key',
    provider: ZCODE,
    kind: 'apiKey',
    // zcodeCliConfigured is the ZCode CLI's own sign-in, which Orca must leave alone.
    isSaved: async () => (await window.api.zcodePlanCredentials.getStatus()).apiKeyConfigured,
    clear: async () => (await window.api.zcodePlanCredentials.clearApiKey()).apiKeyConfigured
  },
  {
    id: 'opencode-go-api-key',
    provider: OPENCODE_GO,
    kind: 'apiKey',
    isSaved: async () => (await window.api.opencodeGoCredentials.getStatus()).apiKeyConfigured,
    clear: async () => (await window.api.opencodeGoCredentials.clearApiKey()).apiKeyConfigured
  },
  {
    id: 'opencode-go-session-cookie',
    provider: OPENCODE_GO,
    kind: 'sessionCookie',
    isSaved: openCodeCookieSaved,
    clear: async () => {
      // Sent alone: only a targeted empty value drops the sealed copy.
      await appStoreActions.updateSettingsOrThrow({ opencodeSessionCookie: '' })
      return openCodeCookieSaved()
    }
  }
]

export type RetiredCredentialsRead = {
  saved: RetiredCredential[]
  /** Providers whose saved credentials could not be checked. */
  unreadable: string[]
}

export async function readRetiredCredentials(): Promise<RetiredCredentialsRead> {
  const results = await Promise.allSettled(SOURCES.map(async (source) => source.isSaved()))
  const saved: RetiredCredential[] = []
  const unreadable = new Set<string>()
  results.forEach((result, index) => {
    const { id, provider, kind } = SOURCES[index]
    if (result.status === 'rejected') {
      unreadable.add(provider)
    } else if (result.value) {
      saved.push({ id, provider, kind })
    }
  })
  return { saved, unreadable: [...unreadable] }
}

/** True once the credential is gone. */
export async function clearRetiredCredential(id: string): Promise<boolean> {
  const source = SOURCES.find((entry) => entry.id === id)
  if (!source) {
    return false
  }
  try {
    return !(await source.clear())
  } catch {
    // Not logged: the error may name where the key was kept.
    return false
  }
}
