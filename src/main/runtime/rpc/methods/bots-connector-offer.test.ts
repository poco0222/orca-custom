import { beforeEach, describe, expect, it, vi } from 'vitest'
import { connectorOfferBody, connectorOfferOf } from '../../../../shared/bots/bot-connector-offer'
import type { RpcContext } from '../core'

const state = vi.hoisted(
  (): {
    links: { link: Record<string, unknown> }[]
    appended: number
    written: boolean
    conversationTurn: boolean
    seam: boolean
    store: boolean
    cloud: string
    github: { installationId: string } | null
  } => ({
    links: [],
    appended: 0,
    written: true,
    conversationTurn: true,
    seam: true,
    store: true,
    cloud: 'ok',
    github: null
  })
)
const BOT = {
  id: 'bot-1',
  name: 'Ada',
  get github() {
    return state.github
  }
}

vi.mock('../../../bots/bot-session-tabs', () => ({ botOfSession: () => BOT }))
vi.mock('../../../bots/bot-group-session-access', () => ({ refuseBotGroupRoomCard: () => {} }))
vi.mock('../../../bots/orca-sign-in-server', () => ({ orcaSignInServer: () => undefined }))
vi.mock('../../../native-chat/agent-session-wire/host/structured-agent-session-registry', () => ({
  getStructuredAgentSessionHost: () => ({
    captureAgentStartDestination: async (sessionId: string) => ({ sessionId }),
    appendAgentStart: async () => {
      state.appended += 1
      return state.written
    }
  })
}))
vi.mock('../../../external-conversations/external-conversation-links', () => ({
  findLinksForSession: () => state.links
}))
vi.mock('../../../external-conversations/external-conversation-chat', () => ({
  runtimeChatHost: () => ({})
}))

const { BOT_CONNECTOR_OFFER_METHOD, CONNECTOR_OFFER_NOT_SHOWN } =
  await import('./bots-connector-offer')

// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the offer handler reads only these runtime fields.
const context = {
  runtime: {
    bots: { assertEnabled: () => {} },
    lookAround: { botOfLook: () => null },
    getConnectorCloud: () => ({ status: () => state.cloud }),
    getExternalConversationSeam: () =>
      state.seam ? { conversationTurn: () => state.conversationTurn } : null,
    ensureStructuredAgentSessionHost: async () => {},
    servesWithoutWindow: () => false,
    requireStore: () => {
      if (!state.store) {
        throw new Error('runtime_unavailable')
      }
      return {}
    }
  },
  pairedDeviceId: undefined
} as unknown as RpcContext

const GITHUB_LINK = {
  source: 'github',
  externalId: 'acme/app#12',
  sessionId: 'chat-1',
  bot: { kind: 'bot', botId: 'bot-1' },
  place: 'acme/app#12'
}

async function offer(
  source: 'github' | 'webhook' = 'github'
): Promise<{ offered: boolean; message: string }> {
  return BOT_CONNECTOR_OFFER_METHOD.handler({ callerSessionId: 'chat-1', source }, context)
}

describe('bots.connector.offer', () => {
  beforeEach(() => {
    state.links = [{ link: GITHUB_LINK }]
    state.appended = 0
    state.written = true
    state.conversationTurn = true
    state.seam = true
    state.store = true
    state.cloud = 'ok'
    state.github = null
  })

  it('tells a bot answering a GitHub thread that the card is only in Orca, and what to write there', async () => {
    const result = await offer()
    expect(result.offered).toBe(true)
    expect(state.appended).toBe(1)
    expect(result.message).toContain('Your owner now sees a Connect card for GitHub')
    expect(result.message).toContain('not in acme/app#12 on GitHub')
    expect(result.message).toContain('Say in it that the card is waiting in Orca.')
    expect(result.message).not.toContain("Don't tell them where to click")
  })

  it.each(['slack', 'linear', 'unknown'])(
    'does not offer %s or direct an owner to an old thread',
    async (source) => {
      expect(
        BOT_CONNECTOR_OFFER_METHOD.params.safeParse({ callerSessionId: 'chat-1', source }).success
      ).toBe(false)
      state.links = [{ link: { ...GITHUB_LINK, source } }]
      expect((await offer()).message).not.toContain('only in Orca')
    }
  )

  it.each(['slack', 'linear', 'google', 'github', 'webhook'] as const)(
    'keeps %s history and only exposes supported cards',
    (source) => {
      const body = connectorOfferBody({ botId: 'bot-1', source }, 'Ada')
      const text = body.text
      expect(connectorOfferOf(body)).toEqual(
        source === 'github' || source === 'webhook' ? body.connectorOffer : null
      )
      expect(body.text).toBe(text)
    }
  )

  it('gives the add-access line when the source is already connected', async () => {
    state.github = { installationId: 'i-1' }
    const { message } = await offer()
    expect(message).toContain('add more GitHub repositories or organizations')
  })

  it('gives the sign-in line for a Sign in card', async () => {
    state.cloud = 'signed-out'
    const result = await offer('webhook')
    expect(result.offered).toBe(true)
    expect(result.message).toContain('Sign in line for webhooks')
    expect(result.message).not.toContain("Don't tell them where to click")
  })

  it('keeps the answer for Orca when the turn does not answer its thread', async () => {
    state.conversationTurn = false
    const { message } = await offer()
    expect(message).toContain("Don't tell them where to click")
    expect(message).not.toContain('only in Orca')
  })

  it('keeps the answer for Orca when connectors are off on this host', async () => {
    state.seam = false
    const result = await offer()
    expect(result.offered).toBe(true)
    expect(result.message).toContain("Don't tell them where to click")
  })

  it('still answers for the card it posted when the store is not ready', async () => {
    state.store = false
    const result = await offer()
    expect(result.offered).toBe(true)
    expect(result.message).toContain('Your owner now sees a Connect card for GitHub')
  })

  it('adds nothing for a chat no thread links, or one another bot answers', async () => {
    state.links = []
    expect((await offer()).message).not.toContain('only in Orca')
    state.links = [{ link: { ...GITHUB_LINK, bot: { kind: 'bot', botId: 'bot-2' } } }]
    expect((await offer()).message).not.toContain('only in Orca')
  })

  it("doesn't say a card is shown when the chat changed before it was written", async () => {
    state.written = false
    expect(await offer()).toEqual({ offered: false, message: CONNECTOR_OFFER_NOT_SHOWN })
  })
})
