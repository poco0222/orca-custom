import { defineFixture } from '../../../component-fixtures/component-fixture'
import type { SkillCloudOperation } from '../../../../../shared/skills/sharing/skill-cloud-contract'
import type { BotOwnedShare } from '../../../../../shared/bots/bot-share-status'
import { PublishedBotLinks } from './PublishedBotLinks'

const shares: BotOwnedShare[] = ['Release helper', 'A bot with a much longer name than usual'].map(
  (displayName, index) => ({
    id: `share-${index}`,
    url: `https://share.example.test/bots/fixture-link-${index}`,
    packageId: `package-${index}`,
    name: `bot-fixture${index}`,
    createdAt: '2026-11-01T12:00:00Z',
    canonical: true,
    displayName
  })
)

async function click(frame: HTMLElement, index: number): Promise<void> {
  frame.querySelectorAll<HTMLButtonElement>('button')[index]?.click()
  await new Promise((resolve) => setTimeout(resolve, 200))
}

function linksFixture(
  listed: SkillCloudOperation<BotOwnedShare[]> | null,
  { width = 720, presses = [0] }: { width?: number; presses?: number[] } = {}
): ReturnType<typeof defineFixture> {
  return defineFixture({
    width,
    setup: () => {
      const fallback = window.api.runtime.call
      window.api.runtime.call = async (request) => {
        if (request.method === 'bots.list') {
          return { id: 'fixture', ok: true, result: { bots: [] }, _meta: { runtimeId: 'fixture' } }
        }
        if (request.method !== 'bots.share.status') {
          return fallback(request)
        }
        if (!listed) {
          throw new Error('Fixture cloud unavailable')
        }
        return { id: 'fixture', ok: true, result: listed, _meta: { runtimeId: 'fixture' } }
      }
    },
    render: () => <PublishedBotLinks />,
    interact: async (frame) => {
      for (const press of presses) {
        await click(frame, press)
      }
    }
  })
}

export const notRead = linksFixture({ status: 'ok', value: [] }, { presses: [] })
export const links = linksFixture({ status: 'ok', value: shares })
export const linksNarrow = linksFixture({ status: 'ok', value: shares }, { width: 276 })
export const confirmStop = linksFixture({ status: 'ok', value: shares }, { presses: [0, 1] })
export const empty = linksFixture({ status: 'ok', value: [] })
export const signedOut = linksFixture({ status: 'unconfigured', message: '' })
export const failed = linksFixture(null)
