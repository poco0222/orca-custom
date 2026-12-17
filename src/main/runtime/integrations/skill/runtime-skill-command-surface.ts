import '../../../../shared/git/admission/git-admission-state'
import '../../../crash-reporting/process-exits/main-process-lifecycle-identity'
import { SharingUnavailableOnHostError } from '../../../../shared/remote-runtime/host-status/sharing-unavailable-on-host'
import { RuntimeSkillInstallQueries } from './runtime-skill-install-queries'
import type {
  RuntimeSkillCommandSurface,
  RuntimeSkillCommandHost
} from './runtime-skill-command-contract'
import type { SkillCloudOptions } from '../../../../shared/skills/sharing/skill-cloud-contract'
import type { SkillCloudService } from '../../../skills/cloud/skill-cloud-package-service'

export class RuntimeSkillCommands
  extends RuntimeSkillInstallQueries
  implements RuntimeSkillCommandSurface
{
  private skillCloudService: SkillCloudService | null = null

  constructor(host: RuntimeSkillCommandHost) {
    super(host)
  }

  setSkillCloudService(service: SkillCloudService): void {
    this.skillCloudService = service
  }
  private requireCloud(): SkillCloudService {
    if (!this.skillCloudService) {
      throw new SharingUnavailableOnHostError()
    }
    return this.skillCloudService
  }
  resolveSkillShare(shareId: string, options: SkillCloudOptions) {
    return this.requireCloud().resolveShare(shareId, options)
  }
  createSkillDownloadGrant(
    shareId: string,
    options: SkillCloudOptions & { versionId?: string; installTarget?: 'local' | 'remote' }
  ) {
    return this.requireCloud().createDownloadGrant(shareId, options)
  }
  createSkillPackageVersionDownloadGrant(
    packageId: string,
    versionId: string,
    options: SkillCloudOptions & { installTarget?: 'local' | 'remote' }
  ) {
    return this.requireCloud().createPackageVersionDownloadGrant(packageId, versionId, options)
  }
  getSkillPackage(packageId: string, options: SkillCloudOptions) {
    return this.requireCloud().getPackage(packageId, options)
  }
}
