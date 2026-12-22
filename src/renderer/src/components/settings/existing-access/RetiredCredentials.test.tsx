// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import { ConfirmationDialogProvider } from '../../dismiss/confirmation/confirmation-dialog'
import { RetiredCredentials } from './RetiredCredentials'

const { toast } = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('sonner', () => ({ toast }))

const SYNTHETIC_COOKIE = 'synthetic-cookie-value'
const initialState = useAppStore.getState()

let saved: { minimaxKey: boolean; minimaxCookie: boolean; zcode: boolean; opencode: boolean }
const minimaxStatus = () => ({
  apiKeyConfigured: saved.minimaxKey,
  cookieConfigured: saved.minimaxCookie
})
const minimaxCredentials = {
  getStatus: vi.fn(),
  clearApiKey: vi.fn(),
  clearCookie: vi.fn(),
  saveApiKey: vi.fn(),
  saveCookie: vi.fn()
}
const zcodePlanCredentials = { getStatus: vi.fn(), clearApiKey: vi.fn(), saveApiKey: vi.fn() }
const opencodeGoCredentials = { getStatus: vi.fn(), clearApiKey: vi.fn(), saveApiKey: vi.fn() }
const updateSettingsOrThrow = vi.fn()
const clears = [
  minimaxCredentials.clearApiKey,
  minimaxCredentials.clearCookie,
  zcodePlanCredentials.clearApiKey,
  opencodeGoCredentials.clearApiKey,
  updateSettingsOrThrow
]

function setCookie(opencodeSessionCookie: string): void {
  useAppStore.setState({ settings: { ...getDefaultSettings('/tmp'), opencodeSessionCookie } })
}

function show(): void {
  render(
    <ConfirmationDialogProvider>
      <RetiredCredentials />
    </ConfirmationDialogProvider>
  )
}

async function answer(row: string, button: 'Clear' | 'Cancel'): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: `Clear ${row}` }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText(`Clear ${row}?`)).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('button', { name: button }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
}

describe('RetiredCredentials', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    saved = { minimaxKey: false, minimaxCookie: false, zcode: false, opencode: false }
    minimaxCredentials.getStatus.mockImplementation(async () => minimaxStatus())
    minimaxCredentials.clearApiKey.mockImplementation(async () => {
      saved.minimaxKey = false
      return minimaxStatus()
    })
    minimaxCredentials.clearCookie.mockImplementation(async () => {
      saved.minimaxCookie = false
      return minimaxStatus()
    })
    zcodePlanCredentials.getStatus.mockImplementation(async () => ({
      apiKeyConfigured: saved.zcode,
      zcodeCliConfigured: true
    }))
    zcodePlanCredentials.clearApiKey.mockImplementation(async () => {
      saved.zcode = false
      return { apiKeyConfigured: false, zcodeCliConfigured: true }
    })
    opencodeGoCredentials.getStatus.mockImplementation(async () => ({
      apiKeyConfigured: saved.opencode
    }))
    opencodeGoCredentials.clearApiKey.mockImplementation(async () => {
      saved.opencode = false
      return { apiKeyConfigured: false }
    })
    updateSettingsOrThrow.mockImplementation(async () => setCookie(''))
    useAppStore.setState({ updateSettingsOrThrow })
    setCookie('')
    Reflect.set(window, 'api', { minimaxCredentials, zcodePlanCredentials, opencodeGoCredentials })
  })
  afterEach(() => {
    cleanup()
    useAppStore.setState(initialState, true)
  })

  it('shows nothing when none is saved, even with the ZCode CLI signed in', async () => {
    show()
    await waitFor(() => expect(opencodeGoCredentials.getStatus).toHaveBeenCalled())
    await Promise.resolve()
    expect(screen.queryByText('Saved keys no longer used')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('lists only what is saved, never its value, and clears nothing by itself', async () => {
    saved.minimaxKey = true
    setCookie(SYNTHETIC_COOKIE)
    show()
    await screen.findByRole('button', { name: 'Clear MiniMax · API key' })
    expect(
      screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))
    ).toEqual(['Clear MiniMax · API key', 'Clear OpenCode Go · Session cookie'])
    expect(document.body.innerHTML).not.toContain(SYNTHETIC_COOKIE)
    expect(document.querySelector('input')).toBeNull()
    for (const clear of clears) {
      expect(clear).not.toHaveBeenCalled()
    }
  })

  it.each([
    ['MiniMax · API key', minimaxCredentials.clearApiKey],
    ['MiniMax · Session cookie', minimaxCredentials.clearCookie],
    ['ZCode (GLM Coding Plan) · API key', zcodePlanCredentials.clearApiKey],
    ['OpenCode Go · API key', opencodeGoCredentials.clearApiKey],
    ['OpenCode Go · Session cookie', updateSettingsOrThrow]
  ])('clears only %s once confirmed', async (row, expected) => {
    saved = { minimaxKey: true, minimaxCookie: true, zcode: true, opencode: true }
    setCookie(SYNTHETIC_COOKIE)
    show()
    await answer(row, 'Cancel')
    expect(expected).not.toHaveBeenCalled()

    await answer(row, 'Clear')
    await waitFor(() => expect(screen.queryByRole('button', { name: `Clear ${row}` })).toBeNull())
    expect(expected).toHaveBeenCalledTimes(1)
    for (const clear of clears.filter((entry) => entry !== expected)) {
      expect(clear).not.toHaveBeenCalled()
    }
    expect(screen.getAllByRole('button')).toHaveLength(4)
    expect(toast.success).toHaveBeenCalledWith(`Cleared ${row}.`)
  })

  it('sends the cookie clear alone, since settings drop it from a wider update', async () => {
    setCookie(SYNTHETIC_COOKIE)
    show()
    await answer('OpenCode Go · Session cookie', 'Clear')
    await waitFor(() =>
      expect(updateSettingsOrThrow).toHaveBeenCalledWith({ opencodeSessionCookie: '' })
    )
  })

  it('offers to clear a sealed cookie that settings show as empty', async () => {
    let sealed = true
    opencodeGoCredentials.getStatus.mockImplementation(async () => ({
      apiKeyConfigured: false,
      sessionCookieConfigured: sealed
    }))
    updateSettingsOrThrow.mockImplementationOnce(async () => {})
    show()
    const row = 'OpenCode Go · Session cookie'
    await answer(row, 'Clear')
    // Settings were empty all along, so only the host can say the sealed copy is still there.
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(screen.getByRole('button', { name: `Clear ${row}` })).toBeTruthy()

    updateSettingsOrThrow.mockImplementationOnce(async () => {
      sealed = false
    })
    await answer(row, 'Clear')
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(`Cleared ${row}.`))
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each([
    ['rejects', () => Promise.reject(new Error('synthetic /private/key/path'))],
    ['leaves the key', async () => ({ apiKeyConfigured: true })]
  ])('keeps the row when the clear %s', async (_case, outcome) => {
    saved.zcode = true
    zcodePlanCredentials.clearApiKey.mockImplementation(outcome)
    show()
    const row = 'ZCode (GLM Coding Plan) · API key'
    await answer(row, 'Clear')
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(`Couldn't clear ${row}. Try again.`)
    )
    expect(toast.success).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: `Clear ${row}` })).toHaveProperty('disabled', false)
  })

  it('names a provider it could not check, still lists the rest, and retries', async () => {
    saved.minimaxKey = true
    saved.opencode = true
    minimaxCredentials.getStatus.mockRejectedValue(new Error('unavailable'))
    show()
    expect((await screen.findByRole('alert')).textContent).toBe(
      "Couldn't check for saved keys: MiniMax"
    )
    expect(screen.getByRole('button', { name: 'Clear OpenCode Go · API key' })).toBeTruthy()

    minimaxCredentials.getStatus.mockImplementation(async () => minimaxStatus())
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: 'Clear MiniMax · API key' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
