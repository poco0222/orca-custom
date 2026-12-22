// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import { proposalCreateParams, templateProposal } from '../../../../shared/bots/bot-proposal'
import { BOT_TEMPLATES } from '../../../../shared/bots/bot-templates'
import { useBotOfferCard } from './use-bot-offer-card'

const createBot = vi.hoisted(() => vi.fn(async () => ({ id: 'made', hostId: 'local' })))
vi.mock('@/lib/bot-catalog', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  createBot
}))

const proposer: Bot = {
  id: 'atlas',
  name: 'Atlas',
  hostId: 'local',
  folder: 'atlas',
  folderWorkspaceId: 'fw-atlas',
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

function offerCard(templateId: string) {
  const setEditing = vi.fn()
  const proposal = { ...templateProposal(BOT_TEMPLATES[0]), templateId }
  const { result } = renderHook(() =>
    useBotOfferCard({
      offer: { botId: proposer.id, offerId: 'offer', offeredAt: 1, proposal },
      proposer,
      bots: [proposer],
      legacyState: { kind: 'open' },
      editing: false,
      setEditing,
      creating: [false, vi.fn(), () => false]
    })
  )
  return { card: result.current, setEditing, proposal }
}

beforeEach(() => createBot.mockClear())

// The proposing computer here advertises no template packages, as an older one does.
it('never edits or creates from a retired template, whichever way it is asked', async () => {
  const { card, setEditing, proposal } = offerCard('meeting-prep')
  await act(async () => {
    card.edit()
    expect(await card.accept()).toBeNull()
    const edited = proposalCreateParams({ ...proposal, name: 'Edited' }, 'claude', {
      templatePackages: false
    })
    expect(await card.dialog.submit(undefined, edited)).toBeNull()
  })
  expect(card).toMatchObject({ retired: true, createBlocked: true, asked: null })
  expect(setEditing).not.toHaveBeenCalled()
  expect(createBot).not.toHaveBeenCalled()
})

it('still edits and creates from a template on offer', async () => {
  const { card, setEditing } = offerCard(BOT_TEMPLATES[0].id)
  await act(async () => {
    card.edit()
    await card.accept()
  })
  expect(card).toMatchObject({ retired: false, createBlocked: false })
  expect(setEditing).toHaveBeenCalledWith(true)
  expect(createBot).toHaveBeenCalledOnce()
})
