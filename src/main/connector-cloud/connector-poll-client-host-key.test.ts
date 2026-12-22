import { describe, expect, it } from 'vitest'
import { pollClientHarness, settle } from './connector-poll-client.test-fixture'
import { fakeSeam } from './fake-connector-seam.test-fixture'

const h = pollClientHarness()

describe('the hello and the host key', () => {
  it('does not send the key if a legacy host provides one', async () => {
    let key: string | null = null
    const { client } = h.startClient(fakeSeam(), undefined, (machine) => {
      machine.shareSend = {
        hostKey: () => key,
        deliver: async () => ({ outcome: 'accepted' })
      }
    })
    await settle()
    expect(h.fake.hellos).toHaveLength(1)
    expect(h.fake.hellos[0]).not.toHaveProperty('hostKey')
    key = `${'A'.repeat(43)}=`
    client.sayChanged()
    await settle()
    expect(h.fake.hellos).toHaveLength(1)
    expect(h.fake.hellos[0]).not.toHaveProperty('hostKey')
    client.sayChanged()
    await settle()
    expect(h.fake.hellos).toHaveLength(1)
    client.stop()
  })
})
