// A mirrored turn's end held behind the owner's posts keeps whom it acts for, as decided when the
// turn ended, through the saved link. A retired mirror may no longer publish it.
import { describe, expect, it } from 'vitest'
import type { ConnectorTurnFor } from '../../shared/connectors/connector-cloud-contract'
import type { ExternalConversationLink } from '../../shared/connectors/external-conversation-link'
import { toConnectorEvent } from '../connector-cloud/connector-event-wire'
import { releaseHeldTurnEnds, withHeldTurnEnd, type ConversationTurnEnd } from './slack-mirror-held'

const end = (turnFor?: ConnectorTurnFor, answerDeliveryId?: string): ConversationTurnEnd => ({
  kind: 'turn-ended',
  conversation: { source: 'slack', externalId: 'T1:C1:1712.1:UBOT' },
  worktreeId: 'w',
  paneKey: 'pane',
  turnId: 7,
  stopReason: 'success',
  at: 1,
  lastAssistantMessage: 'done',
  origin: 'local',
  mirror: true,
  ...(turnFor ? { turnFor } : {}),
  ...(answerDeliveryId ? { answerDeliveryId } : {})
})

/** Held behind the owner's post, saved and read back as the link is, then released when it lands. */
function heldThenReleased(event: ConversationTurnEnd) {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a link with only the fields the hold reads.
  const link = {} as ExternalConversationLink
  const saved: ExternalConversationLink = JSON.parse(
    JSON.stringify(withHeldTurnEnd(link, event, ['post-1']))
  )
  const { ready } = releaseHeldTurnEnds(saved, 'post-1')
  expect(ready).toHaveLength(1)
  return ready[0]!
}

describe('a held mirrored turn end', () => {
  it('retains attribution and delivery locally without publishing a Slack turn', () => {
    for (const turnFor of ['owner', 'someone_else'] as const) {
      const now = toConnectorEvent(end(turnFor, 'delivery-1'), new Set())
      expect(now).toBeNull()
      const released = heldThenReleased(end(turnFor, 'delivery-1'))
      expect(toConnectorEvent(released, new Set())).toBeNull()
      expect(released).toMatchObject({
        turnFor,
        answerDeliveryId: 'delivery-1'
      })
    }
  })

  it('keeps attribution on a live GitHub turn end', () => {
    for (const turnFor of ['owner', 'someone_else'] as const) {
      const { mirror: _mirror, ...event } = end(turnFor, 'delivery-1')
      expect(
        toConnectorEvent(
          { ...event, conversation: { source: 'github', externalId: 'acme/app#42' } },
          new Set()
        )
      ).toMatchObject({ turnFor, answerDeliveryId: 'delivery-1' })
    }
  })

  it('still reads one saved before it said, saying nothing', () => {
    const released = heldThenReleased(end())
    expect(released).not.toBeNull()
    expect(toConnectorEvent(released, new Set())).toBeNull()
    expect(released).not.toHaveProperty('turnFor')
    expect(released).not.toHaveProperty('answerDeliveryId')
  })
})
