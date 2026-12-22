import { defineFixture } from '../../component-fixtures/component-fixture'
import { withBotConnectorRuntime } from '@/lib/bot-connector-host-calls.test-fixture'
import { publishBots } from '@/lib/bot-catalog-snapshot'
import type { Bot } from '../../../../shared/bot-types'
import type { ConnectorOffer } from '../../../../shared/bots/bot-connector-offer'
import { ConfirmationDialogProvider } from '../dismiss/confirmation/confirmation-dialog'
import { NativeChatConnectorOfferCard } from './NativeChatConnectorOfferCard'

// A new bot with nothing connected yet, as its first-run tour finds it.
const scout: Bot = {
  id: 'bot-scout',
  name: 'Scout',
  hostId: 'local',
  folder: 'scout',
  folderWorkspaceId: 'fw-scout',
  agent: 'claude',
  avatar: null,
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  linear: null,
  github: null,
  chatSessionId: null,
  createdAt: 1,
  updatedAt: 1
}

const notAnswered = async (): Promise<{ ok: false; error: string }> => ({
  ok: false,
  error: 'fixture'
})

function stubBots(bot: Bot = scout): void {
  publishBots([bot])
  const runtime: unknown = window.api.runtime
  Reflect.set(window.api, 'runtime', {
    ...(typeof runtime === 'object' ? runtime : {}),
    call: async ({ method }: { method: string }) =>
      method === 'bots.list'
        ? { ok: true, result: { bots: [bot] } }
        : { ok: false, error: { code: 'runtime_error', message: 'not in this fixture' } }
  })
  for (const source of ['botGitHub']) {
    Reflect.set(window.api, source, { state: notAnswered, members: notAnswered })
  }
  withBotConnectorRuntime(window.api)
}

function Offers({ sources }: { sources: ConnectorOffer['source'][] }): React.JSX.Element {
  return (
    <ConfirmationDialogProvider>
      <div className="flex flex-col gap-3 p-4">
        {sources.map((source) => (
          <NativeChatConnectorOfferCard
            key={source}
            offer={{ botId: scout.id, source }}
            messageId={`offer-${source}`}
            fallback=""
          />
        ))}
      </div>
    </ConfirmationDialogProvider>
  )
}

export const offers = defineFixture({
  width: 640,
  setup: () => stubBots(),
  render: () => <Offers sources={['github', 'linear', 'slack']} />
})

export const offersNarrow = defineFixture({
  width: 380,
  setup: () => stubBots(),
  render: () => <Offers sources={['github', 'linear']} />
})

// The owner pressed Dismiss: Connect stays.
export const notNow = defineFixture({
  width: 640,
  setup: () => stubBots({ ...scout, offerAnswers: [{ cardId: 'offer-github', dismissed: true }] }),
  render: () => <Offers sources={['github', 'linear']} />
})

// GitHub already connected: the card still adds repositories or organizations.
export const githubConnected = defineFixture({
  width: 640,
  setup: () => stubBots({ ...scout, github: {} }),
  render: () => <Offers sources={['github']} />
})

// gh signed out on the bot's computer: still Connected, with one line on what to run there.
export const githubConnectedGhSignedOut = defineFixture({
  width: 560,
  setup: () => {
    stubBots({ ...scout, github: {} })
    Reflect.set(window.api, 'botGitHub', {
      state: async () => ({
        ok: true,
        value: {
          installUrl: 'https://github.com/apps/orca-ide/installations/new',
          account: { userId: '42', login: 'cos-orca' },
          installations: [{ installationId: '1', accountLogin: 'stablyai', repositories: null }],
          defaultBotId: null,
          gh: 'signed-out'
        }
      }),
      members: notAnswered
    })
  },
  render: () => <Offers sources={['github']} />
})

export const githubConnectedNarrow = defineFixture({
  width: 380,
  setup: () => stubBots({ ...scout, github: {} }),
  render: () => <Offers sources={['github']} />
})
