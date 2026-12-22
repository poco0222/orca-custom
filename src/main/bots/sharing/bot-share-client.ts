import * as z from 'zod'
import type { BotOwnedShare } from '../../../shared/bots/bot-share-status'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { SkillCloudOperation } from '../../../shared/skills/sharing/skill-cloud-contract'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import { runSkillCloudOperation } from '../../skills/cloud/skill-cloud-auth'
import { skillCloudRequest } from '../../skills/cloud/skill-cloud-request'
import { SkillCloudRequestError } from '../../skills/cloud/skill-cloud-request-error'

const id = lazyZodSchema(() => z.string().regex(/^[A-Za-z0-9_-]{1,128}$/))
const ownedLinks = lazyZodSchema(() =>
  z.array(
    z.object({
      id,
      url: z.string(),
      packageId: id,
      name: z.string(),
      displayName: z.string().optional(),
      createdAt: z.string(),
      canonical: z.boolean(),
      pinnedVersionId: id.optional()
    })
  )
)

function withOwnedLinks<T>(
  operation: (
    links: BotOwnedShare[],
    token: string,
    apiUrl: string,
    assertCurrent: () => void
  ) => Promise<T>
): Promise<SkillCloudOperation<T>> {
  return runSkillCloudOperation({
    userDataPath: getProfileUserDataPath(),
    options: {},
    operation: async (token, apiUrl, assertCurrent) => {
      const result = await skillCloudRequest<{ shares: unknown }>({
        apiUrl,
        authToken: token,
        path: '/v1/bot-shares'
      })
      return operation(ownedLinks.parse(result.shares), token, apiUrl, assertCurrent)
    }
  })
}

export function listBotLinks(): Promise<SkillCloudOperation<BotOwnedShare[]>> {
  return withOwnedLinks(async (links) => links)
}

export function stopBotLink(shareId: string): Promise<SkillCloudOperation<boolean>> {
  return withOwnedLinks(async (links, token, apiUrl, assertCurrent) => {
    if (!links.some((link) => link.id === shareId)) {
      return false
    }
    // The normal post-request account check is too late for a DELETE.
    assertCurrent()
    try {
      await skillCloudRequest<void>({
        apiUrl,
        authToken: token,
        path: `/v1/bot-shares/${encodeURIComponent(shareId)}`,
        method: 'DELETE'
      })
      return true
    } catch (error) {
      if (error instanceof SkillCloudRequestError && error.statusCode === 404) {
        return false
      }
      throw error
    }
  })
}
