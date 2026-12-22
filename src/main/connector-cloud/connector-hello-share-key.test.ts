import { expect, it } from 'vitest'
import { CONNECTOR_CLOUD_BOT_SHARES_FEATURE } from '../../shared/connector-cloud-features'
import { connectorHello, connectorHelloSaid } from './connector-hello'
import { fakeMachine } from './fake-connector-seam.test-fixture'
import { isRecord } from './connector-poll-client.test-fixture'

it('never advertises a legacy host key or team sharing', () => {
  const machine = fakeMachine(() => null)
  machine.shareSend = {
    hostKey: () => `${'A'.repeat(43)}=`,
    deliver: async () => ({ outcome: 'accepted' })
  }
  const { body } = connectorHello(machine, connectorHelloSaid(machine, null))
  expect(body).not.toHaveProperty('hostKey')
  expect(isRecord(body) && body.features).not.toContain(CONNECTOR_CLOUD_BOT_SHARES_FEATURE)
})
