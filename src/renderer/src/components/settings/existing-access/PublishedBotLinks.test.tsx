// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PublishedBotLinks } from './PublishedBotLinks'

const { call, toast } = vi.hoisted(() => ({
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() }
}))
vi.mock('sonner', () => ({ toast }))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: call }))
vi.mock('@/lib/bot-catalog', () => ({
  useHostBots: (hostId: string, enabled: boolean) =>
    enabled && hostId === 'local' ? [{ id: 'aa-1', name: 'Scout' }] : []
}))

const link = (id: string, name: string, displayName?: string) => ({
  id,
  url: `https://example.test/${id}`,
  packageId: id,
  name,
  createdAt: '2026-11-01T00:00:00Z',
  canonical: true,
  displayName
})
const two = [link('s1', 'bot-aa1'), link('s2', 'bot-gone', 'Old helper')]
const LOCAL = { kind: 'local' }

function view(): void {
  fireEvent.click(screen.getByRole('button', { name: 'View' }))
}

describe('PublishedBotLinks', () => {
  beforeEach(() => call.mockReset())
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('asks for links only after View, and only on this computer', async () => {
    call.mockResolvedValue({ status: 'ok', value: two })
    render(<PublishedBotLinks />)
    expect(call).not.toHaveBeenCalled()
    view()
    expect(await screen.findByText('Scout')).toBeTruthy()
    expect(screen.getByText('Old helper')).toBeTruthy()
    expect(call.mock.calls).toEqual([[LOCAL, 'bots.share.status', {}]])
  })

  it('stops only the confirmed link', async () => {
    call.mockResolvedValueOnce({ status: 'ok', value: two })
    render(<PublishedBotLinks />)
    view()
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke Old helper' }))
    expect(call).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(call).toHaveBeenCalledTimes(1)

    call.mockResolvedValueOnce({ status: 'ok', value: true })
    fireEvent.click(screen.getByRole('button', { name: 'Revoke Old helper' }))
    fireEvent.click(screen.getByRole('button', { name: 'Stop sharing' }))
    await waitFor(() => expect(screen.queryByText('Old helper')).toBeNull())
    expect(call).toHaveBeenLastCalledWith(LOCAL, 'bots.share.stop', { shareId: 's2' })
    expect(call).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Scout')).toBeTruthy()
  })

  it('keeps the link and says so when stopping fails', async () => {
    call.mockResolvedValueOnce({ status: 'ok', value: two })
    render(<PublishedBotLinks />)
    view()
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke Scout' }))
    call.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByRole('button', { name: 'Stop sharing' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Failed to revoke shared access.')
    call.mockResolvedValueOnce({ status: 'reconnect-required' })
    fireEvent.click(screen.getByRole('button', { name: 'Stop sharing' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('expired'))
    expect(screen.getByText('Scout')).toBeTruthy()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('treats a link already stopped elsewhere as gone', async () => {
    call.mockResolvedValueOnce({ status: 'ok', value: [two[0]] })
    render(<PublishedBotLinks />)
    view()
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke Scout' }))
    call.mockResolvedValueOnce({ status: 'ok', value: false })
    fireEvent.click(screen.getByRole('button', { name: 'Stop sharing' }))
    expect(await screen.findByText('No active links.')).toBeTruthy()
    expect(toast.success).toHaveBeenCalledWith('Shared access was already revoked.')
  })

  it.each([
    [{ status: 'ok', value: [] }, 'No active links.', 'View'],
    [{ status: 'unconfigured', message: '' }, 'Signed out of Orca', 'Retry'],
    [
      { status: 'reconnect-required' },
      'Your session expired. Sign in again to use cloud features.',
      'Retry'
    ],
    [new Error('offline'), 'Failed to load shared access grants.', 'Retry']
  ])('tells apart empty, signed out and failed (%#)', async (outcome, text, button) => {
    call.mockImplementationOnce(async () => {
      if (outcome instanceof Error) {
        throw outcome
      }
      return outcome
    })
    render(<PublishedBotLinks />)
    view()
    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.getByRole('button', { name: button })).toBeTruthy()
  })
})
