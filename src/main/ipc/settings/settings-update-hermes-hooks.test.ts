import { afterEach, describe, expect, it, vi } from 'vitest'
import * as catalog from '../../../shared/agent-launch/custom-supported-agents'
import { getDefaultSettings } from '../../../shared/orca-profiles/constants'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { Store } from '../../persistence/loading-store/store'
import { applySettingsUpdateSideEffects } from './settings-update-side-effects'

const applyHooks = vi.hoisted(() => vi.fn(async () => []))

vi.mock('electron', () => ({ app: { isPackaged: false } }))
vi.mock('../../claude/agent-view/agent-view-service', () => ({
  getClaudeAgentViewService: () => ({ reconcile: vi.fn(async () => {}) })
}))
vi.mock('../../agent-hooks/installation/managed-agent-hook-controls', () => ({
  applyAgentStatusHooksEnabled: applyHooks
}))
vi.mock('../../telemetry/client', () => ({ track: vi.fn() }))
vi.mock('../../i18n/main-i18n', () => ({ setMainUiLanguage: vi.fn(async () => {}) }))
vi.mock('../../menu/register-app-menu', () => ({ rebuildAppMenu: vi.fn() }))
vi.mock('../../tray/system-tray', () => ({ rebuildSystemTrayMenu: vi.fn() }))
vi.mock('../../browser/sessions/profiles/browser-session-registry', () => ({
  browserSessionRegistry: { listProfiles: () => [] }
}))
vi.mock('../../workspaces/creation/worktree-root-preparation', () => ({
  prepareLocalWorktreeRootsForRepos: vi.fn(async () => {})
}))
vi.mock('../worktrees/creation/worktree-base-directory-watcher', () => ({
  scheduleCurrentWorktreeBaseDirectoryWatcherSync: vi.fn()
}))

async function saveSettings(
  before: GlobalSettings,
  sanitizedArgs: Partial<GlobalSettings>
): Promise<GlobalSettings> {
  const result = { ...before, ...sanitizedArgs }
  await applySettingsUpdateSideEffects({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: an Arguments save reads only getSettings from the store.
    store: { getSettings: () => result } as unknown as Store,
    sanitizedArgs,
    before,
    result
  })
  return result
}

const saveHermesArguments = (before: GlobalSettings, value: string) =>
  saveSettings(before, { agentDefaultArgs: { ...before.agentDefaultArgs, hermes: value } })

// Preserve the upstream installation contract in a synthetic catalog that includes Hermes.
function includeHermes() {
  const supported = catalog.isCustomSupportedAgent
  vi.spyOn(catalog, 'isCustomSupportedAgent').mockImplementation(
    (agent) => agent === 'hermes' || supported(agent)
  )
}

describe('saving Hermes Arguments in the desktop settings', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    applyHooks.mockClear()
  })

  it('leaves retired Hermes hooks alone when a profile or home changes in Custom', async () => {
    const defaults = getDefaultSettings('/home/user')
    const work = await saveHermesArguments(defaults, '-p work')
    await saveSettings(work, { agentDefaultEnv: { hermes: { HERMES_HOME: '/srv/hermes' } } })
    expect(applyHooks).not.toHaveBeenCalled()
  })

  it("gives only Hermes' newly selected profile Orca's plugin", async () => {
    includeHermes()
    const defaults = getDefaultSettings('/home/user')
    const work = await saveHermesArguments(defaults, '-p work')
    expect(applyHooks).toHaveBeenCalledTimes(1)
    expect(applyHooks.mock.calls[0]).toEqual([
      true,
      work,
      expect.objectContaining({ agents: ['hermes'], userInitiated: true })
    ])

    // Saves that keep the profile, or with Hermes' hooks off, start no install.
    await saveHermesArguments(work, '--yolo -p work')
    await saveHermesArguments({ ...defaults, agentStatusHooksEnabled: false }, '-p work')
    await saveHermesArguments({ ...defaults, disabledTuiAgents: ['hermes'] }, '-p work')
    expect(applyHooks).toHaveBeenCalledTimes(1)
  })

  it('gives the Hermes home a launch env newly pins the plugin', async () => {
    includeHermes()
    const defaults = getDefaultSettings('/home/user')
    const saveHermesEnv = (before: GlobalSettings, env: Record<string, string>) =>
      saveSettings(before, { agentDefaultEnv: { ...before.agentDefaultEnv, hermes: env } })
    const pinned = await saveHermesEnv(defaults, { HERMES_HOME: '/srv/hermes' })
    expect(applyHooks).toHaveBeenCalledTimes(1)
    expect(applyHooks.mock.calls[0]).toEqual([
      true,
      pinned,
      expect.objectContaining({ agents: ['hermes'] })
    ])

    // Other variables leave Hermes where it runs.
    await saveHermesEnv(pinned, { HERMES_HOME: '/srv/hermes', FOO: '1' })
    expect(applyHooks).toHaveBeenCalledTimes(1)
  })
})
