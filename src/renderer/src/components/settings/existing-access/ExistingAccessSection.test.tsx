// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { replacePairedMobileDevices } from '../../mobile/paired-mobile-devices'
import { ConfirmationDialogProvider } from '../../dismiss/confirmation/confirmation-dialog'
import { ExistingAccessSection } from './ExistingAccessSection'

const { toast } = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('sonner', () => ({ toast }))

const phone = { deviceId: 'phone', name: 'Pixel', pairedAt: 1, lastSeenAt: 1 }
const link = { deviceId: 'link', name: 'Work laptop', createdAt: 1, lastSeenAt: null }

const mobile = {
  listDevices: vi.fn(),
  listRuntimeAccessGrants: vi.fn(),
  revokeDevice: vi.fn(),
  revokeRuntimeAccess: vi.fn(),
  onDevicesChanged: () => () => {}
}
const noKeys = {
  minimaxCredentials: {
    getStatus: async () => ({ apiKeyConfigured: false, cookieConfigured: false })
  },
  zcodePlanCredentials: { getStatus: async () => ({ apiKeyConfigured: false }) },
  opencodeGoCredentials: { getStatus: async () => ({ apiKeyConfigured: false }) }
}

describe('ExistingAccessSection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    replacePairedMobileDevices([])
    mobile.listDevices.mockResolvedValue({ devices: [] })
    mobile.listRuntimeAccessGrants.mockResolvedValue({ grants: [] })
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        disconnect(): void {}
      }
    )
    Reflect.set(window, 'api', { mobile, ...noKeys })
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('lists no phone or link once none is left', async () => {
    render(<ExistingAccessSection />, { wrapper: ConfirmationDialogProvider })
    await waitFor(() => expect(mobile.listRuntimeAccessGrants).toHaveBeenCalled())
    expect(screen.queryByText('Paired devices')).toBeNull()
    expect(screen.queryByText('Active links')).toBeNull()
    expect(screen.queryByRole('button', { name: /Revoke|Retry/ })).toBeNull()
  })

  it('revokes a phone and a link that already had access', async () => {
    mobile.listDevices.mockResolvedValueOnce({ devices: [phone] })
    mobile.listRuntimeAccessGrants.mockResolvedValueOnce({ grants: [link] })
    mobile.revokeDevice.mockResolvedValue({ revoked: true })
    mobile.revokeRuntimeAccess.mockResolvedValue({ revoked: true })
    render(<ExistingAccessSection />, { wrapper: ConfirmationDialogProvider })

    fireEvent.click(await screen.findByRole('button', { name: 'Revoke Pixel' }))
    await waitFor(() => expect(screen.queryByText('Pixel')).toBeNull())
    expect(mobile.revokeDevice).toHaveBeenCalledWith({ deviceId: 'phone' })

    fireEvent.click(screen.getByRole('button', { name: 'Revoke Work laptop' }))
    await waitFor(() => expect(screen.queryByText('Work laptop')).toBeNull())
    expect(mobile.revokeRuntimeAccess).toHaveBeenCalledWith({ deviceId: 'link' })
    expect(toast.success).toHaveBeenCalledTimes(2)
  })

  it('keeps a phone listed when it was not revoked', async () => {
    mobile.listDevices.mockResolvedValue({ devices: [phone] })
    mobile.revokeDevice.mockResolvedValue({ revoked: false })
    render(<ExistingAccessSection />, { wrapper: ConfirmationDialogProvider })
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke Pixel' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(toast.success).not.toHaveBeenCalled()
    expect(screen.getByText('Pixel')).toBeTruthy()
  })

  it('drops a revoked phone even when the list cannot be re-read', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    mobile.listDevices.mockResolvedValueOnce({ devices: [phone] })
    mobile.revokeDevice.mockResolvedValue({ revoked: false, alreadyRevoked: true })
    render(<ExistingAccessSection />, { wrapper: ConfirmationDialogProvider })
    const revoke = await screen.findByRole('button', { name: 'Revoke Pixel' })
    mobile.listDevices.mockRejectedValue(new Error('unavailable'))
    fireEvent.click(revoke)
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Device revoked'))
    expect(screen.queryByText('Pixel')).toBeNull()
    logged.mockRestore()
  })

  it('keeps a link that failed to revoke, ready to try again', async () => {
    mobile.listRuntimeAccessGrants.mockResolvedValue({ grants: [link] })
    mobile.revokeRuntimeAccess.mockRejectedValue(new Error('offline'))
    render(<ExistingAccessSection />, { wrapper: ConfirmationDialogProvider })
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke Work laptop' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('offline'))
    const retry = screen.getByRole<HTMLButtonElement>('button', { name: 'Revoke Work laptop' })
    await waitFor(() => expect(retry.disabled).toBe(false))
  })

  it('offers Retry when access cannot be read', async () => {
    mobile.listRuntimeAccessGrants.mockRejectedValueOnce(new Error('unavailable'))
    render(<ExistingAccessSection />, { wrapper: ConfirmationDialogProvider })
    mobile.listRuntimeAccessGrants.mockResolvedValue({ grants: [link] })
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Work laptop')).toBeTruthy()
  })
})
