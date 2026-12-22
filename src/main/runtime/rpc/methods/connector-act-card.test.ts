import { beforeEach, describe, expect, it, vi } from 'vitest'

const { postConnectorAction } = vi.hoisted(() => ({ postConnectorAction: vi.fn() }))
vi.mock('../../../bots/bot-session-tabs', () => ({
  botOfSession: () => ({ id: 'bot-1', name: 'Reviewer' })
}))
vi.mock('../../../bots/bot-turn-for', () => ({ botTurnFor: async () => undefined }))
vi.mock('../../../connector-cloud/connector-actions', () => ({ postConnectorAction }))

import { CONNECTOR_ACT_METHOD } from './connector-act'

function context(features: string[]) {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a reply reaches the cloud reading only these runtime fields.
  return {
    runtime: {
      bots: { enabled: () => true },
      lookAround: { botOfTidyUp: () => null, botOfLook: () => null },
      getConnectorCloud: () => ({ cloudFeatures: () => new Set(features), status: () => 'ready' }),
      getExternalConversationSeam: () => undefined
    }
  } as unknown as Parameters<typeof CONNECTOR_ACT_METHOD.handler>[1]
}

const cardReply = {
  sessionId: 'session-1',
  verb: 'reply' as const,
  args: {
    card: {
      title: 'Deploy #42',
      blocks: [{ type: 'text' as const, text: 'All checks passed.' }]
    },
    postId: 'p-card-1'
  }
}

describe('connector.act reply card', () => {
  beforeEach(() => {
    postConnectorAction.mockReset()
    postConnectorAction.mockResolvedValue({ ok: true, value: { ok: true, result: {} } })
  })

  it('refuses the retired payload even if the cloud supports it', async () => {
    await expect(
      CONNECTOR_ACT_METHOD.handler(cardReply, context(['actions', 'reply.card']))
    ).rejects.toMatchObject({
      code: 'connector_invalid_request'
    })
    expect(postConnectorAction).not.toHaveBeenCalled()
  })
})
