import { expect, it } from 'vitest'
import { BotCreate, BotCreateOfferRequest } from '../rpc-contract/bots-lifecycle-params'
import { BotRemoteOfferCreateParams } from '../rpc-contract/bot-remote-offer-params'
import { BotProposalSchema, proposalCreateParams, templateProposal } from './bot-proposal'
import { BOT_TEMPLATES } from './bot-templates'

it('reads old proposals without allowing retired templates through package or seed creation', () => {
  const old = BotProposalSchema.parse({
    name: 'Scout',
    purpose: 'Review reports',
    templateId: 'standup'
  })
  expect(BotCreateOfferRequest.safeParse({ ...old, callerSessionId: 'session' }).success).toBe(
    false
  )
  for (const schema of [BotCreate, BotRemoteOfferCreateParams]) {
    for (const templatePackages of [true, false]) {
      const create = proposalCreateParams(old, 'claude', { templatePackages })
      expect(schema.safeParse(create).success).toBe(false)
    }
    expect(
      schema.safeParse({ name: 'Scout', fromTemplate: { id: 'support', skills: [] } }).success
    ).toBe(false)
    for (const template of BOT_TEMPLATES) {
      const create = proposalCreateParams(templateProposal(template), 'claude', {
        templatePackages: true
      })
      expect(schema.parse(create).fromTemplate?.id).toBe(template.id)
    }
  }
})
