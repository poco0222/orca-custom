import { expect, it } from 'vitest'
import { z } from 'zod'
import { ConnectorCloud } from './connector-cloud'
import { fakeMachine } from './fake-connector-seam.test-fixture'

it('refuses legacy share reads before obtaining credentials on a signed-in host', async () => {
  const cloud = new ConnectorCloud({
    userDataPath: 'unused',
    origin: 'https://cloud.test',
    machine: fakeMachine(() => null),
    account: () => 'ada',
    isFenced: () => false,
    mintFor: () => {
      throw new Error('unexpected token request')
    }
  })
  expect(await cloud.readShares('/v1/shares/mine', z.unknown())).toMatchObject({
    ok: false,
    error: 'unsupported'
  })
  expect(await cloud.call('/v1/shares/mine', undefined, z.unknown())).toMatchObject({
    ok: false,
    error: 'unsupported'
  })
  expect(cloud.invites.up).toBe(false)
})
