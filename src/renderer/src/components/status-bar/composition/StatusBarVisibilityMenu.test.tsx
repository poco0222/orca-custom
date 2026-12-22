// @vitest-environment happy-dom
import { cleanup, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { RateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { StatusBarVisibilityMenu } from './StatusBarVisibilityMenu'
import { useAvailableStatusBarToggles } from './use-available-status-bar-toggles'
import { useStatusBarController } from './use-status-bar-controller'

const mocks = vi.hoisted(() => {
  const hoisted: { state: Record<string, unknown>; rateLimits: RateLimitState | null } = {
    state: {},
    rateLimits: null
  }
  return hoisted
})

vi.mock('../../../store/index', () => ({
  useAppStore: Object.assign(
    (selector: (state: Record<string, unknown>) => unknown) => selector(mocks.state),
    { getState: () => mocks.state, subscribe: () => () => {} }
  )
}))
vi.mock('../../../store/workspaces/floating/floating-workspace-unread-selector', () => ({
  selectFloatingWorkspaceHasUnread: () => false
}))
vi.mock('@/lib/keyboard/with-shortcut-hint', () => ({
  useFloatingWorkspaceShortcutLabel: () => null
}))
vi.mock('@/lib/keyboard/useShortcutLabel', () => ({
  useShortcutKeyComboDetails: () => []
}))
vi.mock('../usage/use-usage-host-options', () => ({
  useUsageMachine: () => ({ pickedHostId: null })
}))
vi.mock('../usage/use-owner-usage-rate-limits', () => ({
  getUsageOwnerHostScope: () => null,
  useOwnerUsageRateLimits: () => ({
    owner: null,
    rateLimits: mocks.rateLimits,
    accounts: null,
    remoteOwner: null,
    refreshRemote: null
  })
}))

function Menu(): React.JSX.Element | null {
  const controller = useStatusBarController(false)
  return controller ? (
    <StatusBarVisibilityMenu controller={{ ...controller, menuOpen: true }} />
  ) : null
}

function renderMenu(zcodePlanApiKeyConfigured: boolean): void {
  mocks.rateLimits = createEmptyRateLimitState({ zcodePlanApiKeyConfigured })
  render(<Menu />)
}

beforeEach(() => {
  mocks.state = {
    statusBarVisible: true,
    statusBarItems: ['zcode'],
    // Detection ran and found no ZCode CLI on PATH.
    detectedAgentIds: [],
    ensureDetectedAgents: vi.fn().mockResolvedValue(undefined),
    settings: { experimentalAppRail: true }
  }
})
afterEach(cleanup)

it('offers no toggle for a removed provider, whatever its saved key or item says', () => {
  renderMenu(true)
  for (const name of [
    'ZCode Usage',
    'MiniMax Usage',
    'OpenCode Go Usage',
    'Kimi Usage',
    'Muse Usage',
    'Cursor Usage',
    'Copilot Usage'
  ]) {
    expect(screen.queryByRole('menuitemcheckbox', { name })).toBeNull()
  }
  expect(screen.getByRole('menuitemcheckbox', { name: 'DeepSeek Balance' })).toBeTruthy()

  mocks.state.rateLimits = createEmptyRateLimitState({ zcodePlanApiKeyConfigured: true })
  const toggles = [{ id: 'zcode' as const }, { id: 'deepseek' as const }]
  expect(renderHook(() => useAvailableStatusBarToggles(toggles)).result.current).toEqual([
    { id: 'deepseek' }
  ])
})

it('keeps Antigravity Usage toggle available when targeting WSL even after opt-out, and hides it on host without agy', () => {
  const antigravity = {
    provider: 'antigravity' as const,
    session: { usedPercent: 12, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: null,
    updatedAt: 1,
    error: null,
    status: 'ok' as const
  }
  const disabled = { ...antigravity, session: null, status: 'unavailable' as const }
  mocks.rateLimits = createEmptyRateLimitState({
    antigravity: disabled,
    antigravityTarget: { runtime: 'wsl', wslDistro: 'Ubuntu' }
  })
  render(<Menu />)
  expect(screen.getByRole('menuitemcheckbox', { name: 'Antigravity Usage' })).toBeTruthy()
  cleanup()

  mocks.state.rateLimits = mocks.rateLimits
  expect(
    renderHook(() => useAvailableStatusBarToggles([{ id: 'antigravity' as const }])).result.current
  ).toEqual([{ id: 'antigravity' }])

  mocks.rateLimits = createEmptyRateLimitState({ antigravity: disabled })
  render(<Menu />)
  expect(screen.queryByRole('menuitemcheckbox', { name: 'Antigravity Usage' })).toBeNull()
})
