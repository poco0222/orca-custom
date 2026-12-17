import type {
  SkillCloudDownloadGrant,
  SkillCloudInstallTarget,
  SkillCloudOperation,
  SkillCloudOptions,
  SkillCloudPackageDetails,
  SkillCloudVersion
} from '../../../shared/skills/sharing/skill-cloud-contract'
import { resolveArtifactCloudApiUrl } from '../../artifacts/artifact-cloud-config'
import { runSkillCloudOperation } from './skill-cloud-auth'
import { skillCloudRequest } from './skill-cloud-request'

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

function id(value: string): string {
  if (!ID_PATTERN.test(value)) {
    throw new Error('skill-cloud-id-invalid')
  }
  return encodeURIComponent(value)
}

export class SkillCloudService {
  constructor(private readonly userDataPath: string) {}

  resolveShare(
    shareId: string,
    options: SkillCloudOptions
  ): Promise<SkillCloudOperation<{ id: string; version: SkillCloudVersion }>> {
    return this.withoutAuth(options, async (apiUrl) => {
      const result = await skillCloudRequest<{
        share: { id: string; version: SkillCloudVersion }
      }>({ apiUrl, path: `/v1/skill-shares/${id(shareId)}` })
      return result.share
    })
  }

  createDownloadGrant(
    shareId: string,
    options: SkillCloudOptions & { versionId?: string; installTarget?: SkillCloudInstallTarget }
  ): Promise<SkillCloudOperation<SkillCloudDownloadGrant>> {
    return this.withoutAuth(options, (apiUrl) =>
      skillCloudRequest<SkillCloudDownloadGrant>({
        apiUrl,
        path: `/v1/skill-shares/${id(shareId)}/download-grants`,
        method: 'POST',
        body: {
          ...(options.versionId ? { versionId: options.versionId } : {}),
          ...(options.installTarget ? { installTarget: options.installTarget } : {})
        }
      })
    )
  }

  createPackageVersionDownloadGrant(
    packageId: string,
    versionId: string,
    options: SkillCloudOptions & { installTarget?: SkillCloudInstallTarget }
  ): Promise<SkillCloudOperation<SkillCloudDownloadGrant>> {
    return this.withAuth(options, (token, apiUrl) =>
      skillCloudRequest<SkillCloudDownloadGrant>({
        apiUrl,
        authToken: token,
        path: `/v1/skill-packages/${id(packageId)}/versions/${id(versionId)}/download-grants`,
        method: 'POST',
        body: options.installTarget ? { installTarget: options.installTarget } : {}
      })
    )
  }

  getPackage(
    packageId: string,
    options: SkillCloudOptions
  ): Promise<SkillCloudOperation<SkillCloudPackageDetails>> {
    return this.withAuth(options, async (token, apiUrl) => {
      const result = await skillCloudRequest<{ package: SkillCloudPackageDetails }>({
        apiUrl,
        authToken: token,
        path: `/v1/skill-packages/${id(packageId)}`
      })
      return result.package
    })
  }

  private withAuth<T>(
    options: SkillCloudOptions,
    operation: (token: string, apiUrl: string) => Promise<T>
  ): Promise<SkillCloudOperation<T>> {
    return runSkillCloudOperation({
      userDataPath: this.userDataPath,
      options,
      operation
    })
  }

  private async withoutAuth<T>(
    options: SkillCloudOptions,
    operation: (apiUrl: string) => Promise<T>
  ): Promise<SkillCloudOperation<T>> {
    const value = await operation(resolveArtifactCloudApiUrl(options.apiUrl))
    return { status: 'ok', value }
  }
}
