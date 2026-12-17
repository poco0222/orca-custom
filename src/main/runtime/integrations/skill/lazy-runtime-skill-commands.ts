import type { SkillCloudService } from '../../../skills/cloud/skill-cloud-package-service'
import type {
  RuntimeSkillCommandHost,
  RuntimeSkillCommandSurface
} from './runtime-skill-command-contract'
import type { RuntimeSkillCommands } from './runtime-skill-command-surface'

type LazySkillState = {
  readonly host: RuntimeSkillCommandHost
  skillCloudService: SkillCloudService | null
  loaded: RuntimeSkillCommands | null
  loadingPromise: Promise<RuntimeSkillCommands> | null
}

const lazyStates = new WeakMap<LazyRuntimeSkillCommands, LazySkillState>()

function getState(owner: LazyRuntimeSkillCommands): LazySkillState {
  const state = lazyStates.get(owner)
  if (!state) {
    throw new Error('LazyRuntimeSkillCommands state missing')
  }
  return state
}

function loadSkillCommands(owner: LazyRuntimeSkillCommands): Promise<RuntimeSkillCommands> {
  const state = getState(owner)
  if (state.loaded) {
    return Promise.resolve(state.loaded)
  }
  if (!state.loadingPromise) {
    state.loadingPromise = import('./runtime-skill-command-surface')
      .then(({ RuntimeSkillCommands: Ctor }) => {
        const instance = new Ctor(state.host)
        if (state.skillCloudService) {
          instance.setSkillCloudService(state.skillCloudService)
        }
        state.loaded = instance
        return instance
      })
      .catch((error: unknown) => {
        state.loadingPromise = null
        throw error
      })
  }
  return state.loadingPromise
}

export class LazyRuntimeSkillCommands implements RuntimeSkillCommandSurface {
  constructor(host: RuntimeSkillCommandHost) {
    lazyStates.set(this, {
      host,
      skillCloudService: null,
      loaded: null,
      loadingPromise: null
    })
  }

  setSkillCloudService(service: SkillCloudService): void {
    const state = getState(this)
    state.skillCloudService = service
    state.loaded?.setSkillCloudService(service)
  }

  async resolveSkillShare(...args: Parameters<RuntimeSkillCommandSurface['resolveSkillShare']>) {
    return (await loadSkillCommands(this)).resolveSkillShare(...args)
  }

  async createSkillDownloadGrant(
    ...args: Parameters<RuntimeSkillCommandSurface['createSkillDownloadGrant']>
  ) {
    return (await loadSkillCommands(this)).createSkillDownloadGrant(...args)
  }

  async createSkillPackageVersionDownloadGrant(
    ...args: Parameters<RuntimeSkillCommandSurface['createSkillPackageVersionDownloadGrant']>
  ) {
    return (await loadSkillCommands(this)).createSkillPackageVersionDownloadGrant(...args)
  }

  async getSkillPackage(...args: Parameters<RuntimeSkillCommandSurface['getSkillPackage']>) {
    return (await loadSkillCommands(this)).getSkillPackage(...args)
  }

  async installSharedSkillRequest(
    ...args: Parameters<RuntimeSkillCommandSurface['installSharedSkillRequest']>
  ) {
    return (await loadSkillCommands(this)).installSharedSkillRequest(...args)
  }

  async installSharedSkillBundleRequest(
    ...args: Parameters<RuntimeSkillCommandSurface['installSharedSkillBundleRequest']>
  ) {
    return (await loadSkillCommands(this)).installSharedSkillBundleRequest(...args)
  }

  async planLocalBundledSkills(
    ...args: Parameters<RuntimeSkillCommandSurface['planLocalBundledSkills']>
  ) {
    return (await loadSkillCommands(this)).planLocalBundledSkills(...args)
  }

  async executeLocalBundledSkills(
    ...args: Parameters<RuntimeSkillCommandSurface['executeLocalBundledSkills']>
  ) {
    return (await loadSkillCommands(this)).executeLocalBundledSkills(...args)
  }

  async autoUpdateLocalBundledSkills(
    ...args: Parameters<RuntimeSkillCommandSurface['autoUpdateLocalBundledSkills']>
  ) {
    return (await loadSkillCommands(this)).autoUpdateLocalBundledSkills(...args)
  }

  getSharedSkillInstallProgress(operationId: string) {
    return getState(this).loaded?.getSharedSkillInstallProgress(operationId) ?? null
  }

  cancelSharedSkillInstall(operationId: string) {
    return getState(this).loaded?.cancelSharedSkillInstall(operationId) ?? false
  }

  async previewSharedSkillInstallRequest(
    ...args: Parameters<RuntimeSkillCommandSurface['previewSharedSkillInstallRequest']>
  ) {
    return (await loadSkillCommands(this)).previewSharedSkillInstallRequest(...args)
  }

  async previewSharedSkillBundleInstallRequest(
    ...args: Parameters<RuntimeSkillCommandSurface['previewSharedSkillBundleInstallRequest']>
  ) {
    return (await loadSkillCommands(this)).previewSharedSkillBundleInstallRequest(...args)
  }

  async removeSharedSkillInstallRequest(
    ...args: Parameters<RuntimeSkillCommandSurface['removeSharedSkillInstallRequest']>
  ) {
    return (await loadSkillCommands(this)).removeSharedSkillInstallRequest(...args)
  }

  async listManagedSkillInstalls(
    ...args: Parameters<RuntimeSkillCommandSurface['listManagedSkillInstalls']>
  ) {
    return (await loadSkillCommands(this)).listManagedSkillInstalls(...args)
  }

  async skillInstallDestinationUsesSsh(
    ...args: Parameters<RuntimeSkillCommandSurface['skillInstallDestinationUsesSsh']>
  ) {
    return (await loadSkillCommands(this)).skillInstallDestinationUsesSsh(...args)
  }

  async resolveSkillDiscoveryProviderRoots(
    ...args: Parameters<RuntimeSkillCommandSurface['resolveSkillDiscoveryProviderRoots']>
  ) {
    return (await loadSkillCommands(this)).resolveSkillDiscoveryProviderRoots(...args)
  }

  async beginSkillUpload(...args: Parameters<RuntimeSkillCommandSurface['beginSkillUpload']>) {
    return (await loadSkillCommands(this)).beginSkillUpload(...args)
  }

  async appendSkillUploadChunk(
    ...args: Parameters<RuntimeSkillCommandSurface['appendSkillUploadChunk']>
  ) {
    return (await loadSkillCommands(this)).appendSkillUploadChunk(...args)
  }

  async commitSkillUpload(...args: Parameters<RuntimeSkillCommandSurface['commitSkillUpload']>) {
    return (await loadSkillCommands(this)).commitSkillUpload(...args)
  }

  async cancelSkillUpload(...args: Parameters<RuntimeSkillCommandSurface['cancelSkillUpload']>) {
    return (await loadSkillCommands(this)).cancelSkillUpload(...args)
  }

  async disposeSkillUploadSessions(): Promise<void> {
    const state = getState(this)
    if (state.loaded) {
      return state.loaded.disposeSkillUploadSessions()
    }
    if (state.loadingPromise) {
      const instance = await state.loadingPromise.catch(() => null)
      if (instance) {
        return instance.disposeSkillUploadSessions()
      }
    }
  }
}
