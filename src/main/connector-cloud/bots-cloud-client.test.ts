import { expect, it } from 'vitest'
import { postConnectorAction } from './connector-actions'
import { requestConnector } from './connector-cloud-request'
import { botsCloudClient } from './bots-cloud-client'

it('refuses legacy setup and connection requests before a cloud call', async () => {
  const client = botsCloudClient({
    call: async () => {
      throw new Error('unexpected cloud request')
    }
  })
  const blocked = { ok: false, error: 'unsupported' }
  expect(await client.setUpSlackApp('bot', 'team')).toEqual(blocked)
  expect(await client.startConnect('linear', { loopback: null, switchAccount: false })).toEqual(
    blocked
  )
  expect(await client.redeemConnect('discord', 'code')).toEqual(blocked)
  expect(await client.startDiscordInstall()).toEqual(blocked)
})

it('rejects historical action targets and keeps GitHub references in a mixed lookup', async () => {
  const signal = new AbortController().signal
  const execute = (ref: string) =>
    postConnectorAction(
      {
        call: (path, body, schema) =>
          requestConnector(
            {
              url: `https://cloud.test${path}`,
              body,
              fetchImpl: async () =>
                Response.json({
                  ok: true,
                  result: {
                    matches: [{ ref: 'slack:1' }, { ref: 'github:123' }, { ref: 'future:123' }]
                  }
                })
            },
            schema
          )
      },
      { botId: 'bot', verb: 'find', ref, args: {} },
      signal
    )
  for (const ref of ['slack:1', 'discord:2', 'linear:issue', 'future:123']) {
    expect(await execute(ref)).toMatchObject({ ok: false, error: 'unsupported' })
  }
  expect(await execute('owner/repo#5')).toMatchObject({
    ok: true,
    value: { ok: true, result: { matches: [{ ref: 'github:123' }] } }
  })
})
