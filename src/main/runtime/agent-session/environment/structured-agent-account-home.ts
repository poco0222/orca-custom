import { runningAccountHome } from '../../../native-chat/agent-model-catalog/agent-model-catalog-running-account'
import type { StructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { agentModelCatalogFingerprint } from '../../../native-chat/agent-model-catalog/agent-model-catalog-fingerprint'
import { finishedListingIds } from '../../../../shared/agent-session/options/model-catalog/structured-agent-session-listing-verified-ids'
import { botOfHomeWorkspace } from '../../../../shared/bots/bot-homes'
import { structuredLaunchSeedOptions } from '../../../../shared/native-chat/input/session-options/native-chat-session-option-defaults'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type {
  AgentSessionExecutionLocation,
  AgentSessionRecord
} from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { readGuestCodexAccountHome } from '../../../codex-accounts/managed-homes/guest-codex-account-homes'
import type { AgentSessionAccountKind } from '../../../../shared/agent-session/failures/agent-session-availability'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import { getClaudeProfileRouter } from '../../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { claudeRoutedHomeAsync } from '../../../claude-accounts/profiles/routing/claude-profile-routed-home'
import { normalizeCodexRuntimeSelection } from '../../../codex-accounts/account-management/runtime-selection'
import {
  resolveOrcaManagedCodexHomePath,
  getSystemCodexHomePath
} from '../../../codex/configuration/homes/codex-home-paths'
import { resolveAbsoluteDirOverride } from '../../../../shared/file-access/absolute-dir-override'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'

// Share account-home resolution between create pins and recordless catalog fingerprints or pickers show another account's models.

export type StructuredClaudeAccountHomeDeps = {
  launchEnv: NodeJS.ProcessEnv
  wslDistro: string | null
  /** `identity` names the selected account before its folder exists; the default checks availability. */
  purpose?: 'identity'
  getClaudeConfigDirectory: (
    target: { runtime: 'host' } | { runtime: 'wsl'; wslDistro: string }
  ) => string | null | undefined
}

export async function resolveStructuredClaudeAccountHomePath(
  deps: StructuredClaudeAccountHomeDeps
): Promise<string> {
  // Why only an account: System default keeps the launch-env and configured homes below.
  const router = deps.wslDistro ? undefined : getClaudeProfileRouter()
  const accountHome = router
    ? await claudeRoutedHomeAsync(router, deps.purpose === 'identity' ? 'identity' : 'checked')
    : null
  if (accountHome) {
    return accountHome
  }
  return (
    deps.launchEnv.CLAUDE_CONFIG_DIR?.trim() ||
    deps
      .getClaudeConfigDirectory(
        deps.wslDistro ? { runtime: 'wsl', wslDistro: deps.wslDistro } : { runtime: 'host' }
      )
      ?.trim() ||
    join(homedir(), '.claude')
  )
}

export type StructuredCodexAccountHomeDeps = {
  launchEnv: NodeJS.ProcessEnv
  /** Resolve create-prepared or side-effect-free read homes identically; null selects env/system defaults. Reads must not sync homes or clear selections. */
  resolveLaunchHome:
    | ((input: { launchEnv: NodeJS.ProcessEnv }) => string | null | Promise<string | null>)
    | null
}

export async function resolveStructuredCodexAccountHomePath(
  deps: StructuredCodexAccountHomeDeps
): Promise<string> {
  // A create has no process yet, so the current selection is what it must follow.
  const resolvedHome = await deps.resolveLaunchHome?.({ launchEnv: deps.launchEnv })
  const configuredHome = deps.launchEnv.CODEX_HOME
  return (
    resolvedHome?.trim() ||
    (deps.resolveLaunchHome ? getSystemCodexHomePath() : configuredHome?.trim()) ||
    getSystemCodexHomePath()
  )
}

export function resolveStructuredCodexAccountKind(
  home: string,
  settings: Partial<
    Pick<
      GlobalSettings,
      | 'codexManagedAccounts'
      | 'activeCodexManagedAccountId'
      | 'activeCodexManagedAccountIdsByRuntime'
    >
  >
): AgentSessionAccountKind | undefined {
  const same = (other: string): boolean =>
    normalizeRuntimePathForComparison(home) === normalizeRuntimePathForComparison(other)
  if (
    (settings.codexManagedAccounts ?? []).some(
      (account) => account.managedHomeRuntime !== 'wsl' && same(account.managedHomePath)
    )
  ) {
    return 'managed'
  }
  if (same(getSystemCodexHomePath())) {
    return 'system'
  }
  if (same(resolveOrcaManagedCodexHomePath())) {
    return normalizeCodexRuntimeSelection(settings).host ? 'managed' : 'system'
  }
  return undefined
}

/** Account home from the launch overlay over the runtime env, then the user-home default. */
export function resolveStructuredEnvAccountHomePath(input: {
  launchEnv: NodeJS.ProcessEnv
  variable: string
  /** `env` has the runtime env as its prototype: spreading it or Object.keys drops host values. */
  defaultPath: (homePath: string, env: NodeJS.ProcessEnv) => string
  homePath?: string
}): string {
  const env: NodeJS.ProcessEnv = Object.assign(Object.create(process.env), input.launchEnv)
  return resolveAbsoluteDirOverride(
    env[input.variable],
    input.defaultPath(input.homePath ?? homedir(), env)
  )
}

export async function codexChatPickAccountKey(
  host: StructuredAgentSessionHost,
  record: AgentSessionRecord,
  accounts: GlobalSettings['codexManagedAccounts'] | undefined
): Promise<string | null> {
  const current = await runningAccountHome(
    {
      liveAccountHome: (id) => host.childAccountHome(id),
      getRecord: () => record,
      launchAccountHome: host.deps.launchAccountHome
    },
    record.sessionId
  ).catch(() => null)
  return current?.accountHome
    ? codexChatAccountKey(current.accountHome, record.location, accounts)
    : null
}

/** Resolve only host-proven homes. A late pick must never follow the current account selection. */
export async function codexChatAccountKey(
  home: AgentSessionAccountHome,
  location: Pick<AgentSessionExecutionLocation, 'executionHostId' | 'wslDistro'>,
  accounts: GlobalSettings['codexManagedAccounts'] = []
): Promise<string | null> {
  if (location.executionHostId !== 'local') {
    return null
  }
  if (!('path' in home) || home.variable !== 'CODEX_HOME' || !home.path) {
    return null
  }
  const distro = location.wslDistro
  const path = normalizeRuntimePathForComparison(home.path)
  const matches = accounts.filter(
    (account) =>
      (distro
        ? account.managedHomeRuntime === 'wsl' && account.wslDistro === distro
        : account.managedHomeRuntime !== 'wsl') &&
      [account.managedHomePath, account.wslLinuxHomePath].some(
        (candidate) => candidate && normalizeRuntimePathForComparison(candidate) === path
      )
  )
  if (matches.length > 1) {
    return null
  }
  if (matches[0]) {
    return `acct:${matches[0].id}`
  }
  if (path === normalizeRuntimePathForComparison(getSystemCodexHomePath())) {
    return distro ? `system:wsl:${distro}` : 'system'
  }
  // A guest runtime owns its own settings; the desktop's managed accounts aren't in them.
  const guest = await readGuestCodexAccountHome(home.path)
  return guest ? `acct:${basename(dirname(guest))}` : null
}

export async function codexChatSeed(
  store: Pick<RuntimeStore, 'getSettings' | 'getBots'>,
  location: AgentSessionExecutionLocation,
  home: AgentSessionAccountHome | null
) {
  const settings = store.getSettings()
  const key =
    home && !botOfHomeWorkspace(store.getBots?.() ?? [], location.workspaceId)
      ? await codexChatAccountKey(home, location, settings.codexManagedAccounts)
      : null
  const seed = structuredLaunchSeedOptions(settings, 'codex', 'chat', key)
  if (!key || !home || !seed?.model || settings.agentLaunchChoices?.codex?.model) {
    return seed
  }
  const catalog = getStructuredAgentSessionHost()?.deps.modelCatalog?.snapshot(
    { agent: 'codex', verifiedOnly: true },
    agentModelCatalogFingerprint({
      agent: 'codex',
      accountHome: home,
      wslDistro: location.wslDistro
    })
  )
  if (!catalog || catalog.origin === 'unknown' || !finishedListingIds(catalog)) {
    return seed
  }
  const model = catalog.models.find((row) => row.id === seed.model)
  if (!model) {
    return structuredLaunchSeedOptions(settings, 'codex')
  }
  if (
    seed.effort &&
    model.effortsKnown !== false &&
    ![...model.efforts, ...(model.chatEfforts ?? [])].some((choice) => choice.value === seed.effort)
  ) {
    delete seed.effort
  }
  return seed
}
