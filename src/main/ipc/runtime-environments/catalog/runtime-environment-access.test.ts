import { beforeEach, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../shared/orca-profiles/constants'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import type { Store } from '../../../persistence/loading-store/store'
import { registerRuntimeEnvironmentConnectivityHandlers } from '../connectivity/runtime-environment-connectivity-handlers'
import { registerRuntimeEnvironmentRepairHandler } from '../pairing/runtime-environment-repair-handler'
import { registerSettingsHandlers } from '../../settings/settings'

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())
vi.mock('electron', () => ({
  app: { getPath: () => '/synthetic' },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
      handlers.set(channel, handler),
    removeHandler: (channel: string) => handlers.delete(channel),
    on: () => {}
  }
}))
vi.mock('../../settings/settings-update-side-effects', () => ({
  applySettingsUpdateSideEffects: async () => {}
}))
vi.mock('../../../../shared/remote-runtime/host-store/runtime-environment-store', () => ({
  resolveEnvironment: async (_root: string, selector: string) => {
    const id = selector === 'Legacy name' ? 'old' : selector
    switch (id) {
      case 'old':
        return { id, endpoints: [] }
      case 'linked':
        return {
          id,
          source: 'manual',
          connectionDependency: 'ssh-tunnel',
          sshAccess: { sshTargetId: 'ssh' },
          endpoints: []
        }
      case 'ssh':
        return { id, orcadDeployment: { sshTargetId: 'managed' } }
      case 'wsl':
        return { id, orcadDeployment: { kind: 'wsl' } }
      case 'vm':
        return { id, source: 'ephemeral-vm' }
      default:
        throw new Error('Unknown environment')
    }
  }
}))

const registry = vi.fn(() => '/synthetic')
let settings: GlobalSettings
beforeEach(() => {
  handlers.clear()
  registry.mockClear()
  settings = {
    ...getDefaultSettings('/synthetic'),
    activeRuntimeEnvironmentId: 'old',
    defaultWorktreeHostId: 'runtime:old'
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the settings surface is used by the tested handlers.
  const store = {
    getSettings: () => settings,
    onSettingsChanged: () => {},
    updateSettings: (patch: Partial<GlobalSettings>) => (settings = { ...settings, ...patch })
  } as unknown as Store
  const options = {
    store,
    getUserDataPath: registry,
    invalidateTransport: () => {}
  }
  registerRuntimeEnvironmentConnectivityHandlers(options)
  registerRuntimeEnvironmentRepairHandler(options)
  registerSettingsHandlers(store)
})

async function call(channel: string, args: unknown) {
  const handler = handlers.get(channel)
  if (!handler) {
    throw new Error('Missing handler')
  }
  return handler({ sender: { id: 1 } }, args)
}
const select = (environmentId: string | null) =>
  call('settings:set-active-runtime-environment-preference', { environmentId })

it.each(['addFromPairingCode', 'verifyAndAddFromPairingCode', 'repairFromPairingCode'])(
  'rejects %s before reading the registry',
  async (method) => {
    await expect(
      call(`runtimeEnvironments:${method}`, {
        name: 'new',
        selector: 'old',
        pairingCode: 'synthetic'
      })
    ).rejects.toThrow('pairing is disabled')
    expect(registry).not.toHaveBeenCalled()
  }
)

it('still resolves saved standalone records for management', async () => {
  await expect(call('runtimeEnvironments:resolve', { selector: 'old' })).resolves.toMatchObject({
    id: 'old'
  })
  expect(registry).toHaveBeenCalledOnce()
})

it('preserves an existing standalone preference but cannot restore it after switching to local', async () => {
  await select('old')
  expect(settings.activeRuntimeEnvironmentId).toBe('old')
  await select(null)
  await expect(select('Legacy name')).rejects.toThrow('default')
  await expect(select('linked')).rejects.toThrow('default')
  await expect(select('unknown')).rejects.toThrow('Unknown environment')
  expect(settings.activeRuntimeEnvironmentId).toBeNull()
})

it('prevents a generic settings write from restoring either standalone default', async () => {
  await call('settings:set', { defaultWorktreeHostId: 'runtime:old', showMenuBarIcon: false })
  expect(settings.defaultWorktreeHostId).toBe('runtime:old')
  expect(settings.showMenuBarIcon).toBe(false)
  await select(null)
  await call('settings:set', { activeRuntimeEnvironmentId: 'old', defaultWorktreeHostId: null })
  await expect(call('settings:set', { defaultWorktreeHostId: 'runtime:%6Fld' })).rejects.toThrow(
    'default'
  )
  expect(settings.activeRuntimeEnvironmentId).toBeNull()
  expect(settings.defaultWorktreeHostId).toBeNull()
})

it('allows managed SSH, WSL, VM, local and direct SSH defaults', async () => {
  for (const id of ['ssh', 'wsl', 'vm']) {
    await select(id)
    expect(settings.activeRuntimeEnvironmentId).toBe(id)
  }
  for (const id of [
    'runtime:ssh',
    'runtime:wsl',
    'runtime:vm',
    'local',
    'ssh:target',
    'runtime:relayed-wsl%3Aold%3Awsl'
  ]) {
    await call('settings:set', { defaultWorktreeHostId: id })
    expect(settings.defaultWorktreeHostId).toBe(id)
  }
})
