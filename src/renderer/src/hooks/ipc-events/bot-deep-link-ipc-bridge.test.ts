// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  redeem: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  openSettingsTarget: vi.fn(),
  openSettingsPage: vi.fn()
}))
vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error, info: vi.fn() } }))
vi.mock('@/lib/connector-connect-state', () => ({ redeemConnectorLink: mocks.redeem }))
vi.mock('@/lib/connector-setup-open', () => ({ isConnectorSetupOpen: () => false }))
vi.mock('@/lib/bot-access-requests', () => ({ watchAccessRequests: () => () => {} }))
vi.mock('../../store', () => ({
  useAppStore: {
    getState: () => ({
      workspaceSessionReady: true,
      openSettingsTarget: mocks.openSettingsTarget,
      openSettingsPage: mocks.openSettingsPage
    })
  }
}))

import { registerBotDeepLinkIpcBridge } from './bot-deep-link-ipc-bridge'

/** Opens one `orca://<source>/link` "Open Orca" fallback through the bridge. */
async function openConnectorLink(source: string): Promise<void> {
  const pending = [{ kind: 'connector-link', source, token: 't' }]
  vi.stubGlobal('window', {
    api: {
      ui: {
        consumePendingBotLink: async () => pending.shift() ?? null,
        onBotLinkPending: () => () => {}
      }
    }
  })
  registerBotDeepLinkIpcBridge([])
  await new Promise((resolve) => setTimeout(resolve, 0))
}

afterEach(() => {
  vi.unstubAllGlobals()
  Object.values(mocks).forEach((mock) => mock.mockReset())
})

describe('the "Open Orca" fallback of a connect trip', () => {
  it('says GitHub connected and opens Settings › Bots', async () => {
    mocks.redeem.mockResolvedValue({ ok: true, value: {} })
    await openConnectorLink('github')
    expect(mocks.redeem).toHaveBeenCalledWith('github', 't')
    expect(mocks.success).toHaveBeenCalledWith('GitHub connected.')
    expect(mocks.openSettingsTarget).toHaveBeenCalledWith({ pane: 'bots', repoId: null })
  })

  it('explains a failed sign-in', async () => {
    mocks.redeem.mockResolvedValue({ ok: false, error: 'wrong_account' })
    await openConnectorLink('github')
    expect(mocks.error).toHaveBeenCalledTimes(1)
    expect(mocks.success).not.toHaveBeenCalled()
  })

  it.each(['slack', 'linear', 'discord'])('ignores a %s link', async (source) => {
    await openConnectorLink(source)
    expect(mocks.redeem).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
    expect(mocks.error).not.toHaveBeenCalled()
  })
})
