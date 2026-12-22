// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { refreshAvatarCapability } from './avatar-generation-capability-store'
import { BOT_TEMPLATES } from '../../../../shared/bots/bot-templates'
import { templateProposal } from '../../../../shared/bots/bot-proposal'
import { NewBotDialog } from './NewBotDialog'
import { NewBotPurposeField } from './NewBotPurposeField'

const createBot = vi.hoisted(() =>
  vi.fn(async (_hostId: string, _params: unknown) => ({
    id: 'bot-1',
    name: 'Pebble',
    hostId: 'local'
  }))
)
vi.mock('@/lib/bot-catalog', () => ({
  createBot,
  openBotHomeTab: async () => true,
  useHostBots: () => []
}))
const hostHas = vi.hoisted(() => vi.fn(() => true))
vi.mock('@/lib/bot-host-status', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  useBotHostHas: hostHas
}))
vi.mock('./use-bot-agent-choices', () => ({
  useNewBotAgentMenu: () => ({ model: { state: 'loading' }, choices: ['codex'] })
}))

afterEach(() => {
  cleanup()
  createBot.mockClear()
  hostHas.mockReturnValue(true)
  vi.unstubAllGlobals()
})

function DialogDraft(): React.JSX.Element {
  const [open, setOpen] = useState(true)
  return (
    <TooltipProvider>
      <button onClick={() => setOpen(true)}>Open new bot</button>
      <NewBotDialog open={open} onOpenChange={setOpen} />
    </TooltipProvider>
  )
}

async function openGenerate(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: 'Change picture' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Generate', pressed: false }))
  return screen.findByRole('textbox', { name: 'Picture description' })
}

// Esc closes the description field, then the popover.
async function closePopover(): Promise<void> {
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Picture description' }), { key: 'Escape' })
  fireEvent.keyDown(screen.getByRole('button', { name: 'Generate', pressed: false }), {
    key: 'Escape'
  })
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull())
}

it.each(['Close', 'Create'])(
  'keeps a Generate prompt across popover closes and clears it after %s',
  async (action) => {
    vi.stubGlobal('api', {
      avatarGeneration: {
        capability: async () => ({ agents: [{ agent: 'codex', status: 'ready' }] })
      }
    })
    refreshAvatarCapability()
    render(<DialogDraft />)
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Pebble' } })

    fireEvent.change(await openGenerate(), { target: { value: 'a tiny violet robot gardener' } })
    await closePopover()
    expect(await openGenerate()).toHaveProperty('value', 'a tiny violet robot gardener')

    await closePopover()
    fireEvent.click(screen.getByRole('button', { name: action }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Open new bot' }))
    expect(await openGenerate()).toHaveProperty('value', '')
  }
)

it('marks a cleared box over an over-limit proposal purpose as the name marks a missing name', async () => {
  vi.stubGlobal('api', {})
  render(
    <TooltipProvider>
      <NewBotDialog
        open
        onOpenChange={() => {}}
        proposal={{ name: 'Pebble', purpose: 'x'.repeat(1250) }}
      />
    </TooltipProvider>
  )
  const identity = await screen.findByRole('textbox', { name: 'Identity' })
  fireEvent.change(identity, { target: { value: '' } })
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: /Create/ }))

  const [name, tooLong] = await screen.findAllByRole('alert')
  expect(tooLong.textContent).toBe('Too long · 1250/1000')
  expect(identity.getAttribute('aria-invalid')).toBe('true')
  expect(identity.getAttribute('aria-describedby')).toBe(tooLong.id)
  // Reads as the name's own reason line.
  expect(tooLong.className).toBe(name.className)
})

// Either answer stands for the host: one with template packages, and an older one that would still create.
it.each([true, false])(
  'keeps a retired template’s proposal readable but never creates from it (packages: %s)',
  async (packages) => {
    hostHas.mockReturnValue(packages)
    vi.stubGlobal('api', {})
    render(
      <TooltipProvider>
        <NewBotDialog
          open
          onOpenChange={() => {}}
          proposal={{
            name: 'Memo',
            purpose: 'Gets you ready for meetings.',
            watches: 'Your calendar',
            templateId: 'meeting-prep'
          }}
        />
      </TooltipProvider>
    )
    const name = await screen.findByLabelText<HTMLInputElement>('Name')
    const identity = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Identity' })
    const watches = screen.getByLabelText<HTMLTextAreaElement>('Watches')
    expect([name.value, identity.value, watches.value]).toEqual([
      'Memo',
      'Gets you ready for meetings.',
      'Your calendar'
    ])
    expect([name, identity, watches].every((field) => field.readOnly)).toBe(true)
    const create = screen.getByRole<HTMLButtonElement>('button', { name: 'Create' })
    expect(create.disabled).toBe(true)
    fireEvent.click(create)
    fireEvent.keyDown(name, { key: 'Enter', metaKey: true, ctrlKey: true })
    const form = name.closest('form')
    expect(form).toBeTruthy()
    if (form) {
      fireEvent.submit(form)
    }
    await Promise.resolve()
    expect(createBot).not.toHaveBeenCalled()
  }
)

it.each(BOT_TEMPLATES.map((template) => template.id))(
  'still creates from the %s template',
  async (id) => {
    vi.stubGlobal('api', {})
    const template = BOT_TEMPLATES.find((entry) => entry.id === id)
    if (!template) {
      throw new Error(`Missing template ${id}`)
    }
    render(
      <TooltipProvider>
        <NewBotDialog open onOpenChange={() => {}} proposal={templateProposal(template)} />
      </TooltipProvider>
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Create' }))
    await waitFor(() => expect(createBot).toHaveBeenCalledOnce())
    expect(createBot.mock.calls[0]?.[1]).toMatchObject({ seed: { templateId: id } })
  }
)

it('shows the count from 80% of the limit', () => {
  const field = (value: string) =>
    render(<NewBotPurposeField value={value} tooLong={false} sentLength={0} onChange={() => {}} />)
  field('x'.repeat(799))
  expect(screen.queryByText('799/1000')).toBeNull()
  cleanup()
  field('x'.repeat(800))
  expect(screen.getByText('800/1000')).toBeTruthy()
})
