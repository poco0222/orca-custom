// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { getLocalPreflightContext } from '@/runtime/hosts/preflight/local-preflight-context'
import { localPreflightContextKey } from '@/runtime/hosts/preflight/local-preflight-context-key'
import { replaceRuntimeEnvironmentRevisions } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import type { SettingsHostScope } from '../../settings/host-scope/settings-host-scope'
import { IntegrationsPane } from '../../settings/integrations/IntegrationsPane'
import {
  usePickedPreflightCardStatuses,
  type PreflightCardStatuses
} from './source-control-preflight-card-status'

const { call } = vi.hoisted(() => ({
  call: vi.fn<
    (
      target: unknown,
      method: string,
      params?: unknown,
      options?: { signal?: AbortSignal }
    ) => Promise<unknown>
  >()
}))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: call }))

const environmentId = 'review-host'
const scope: SettingsHostScope = {
  target: { kind: 'environment', environmentId },
  available: true
}

function seedStore(): void {
  useAppStore.setState({
    settings: {
      ...getDefaultSettings('/test'),
      activeRuntimeEnvironmentId: null
    },
    preflightStatus: {
      git: { installed: true },
      gh: { installed: true, authenticated: true },
      gitea: {
        configured: true,
        authenticated: true,
        account: 'store-account',
        baseUrl: null,
        tokenConfigured: true
      }
    },
    preflightStatusHost: { target: { kind: 'local' }, followsWorkspace: false },
    preflightStatusChecked: true,
    refreshPreflightStatus: async () => {}
  })
  useAppStore.setState({
    preflightStatusContextKey: localPreflightContextKey(
      getLocalPreflightContext(useAppStore.getState())
    )
  })
}

const originalApi = window.api

afterEach(() => {
  cleanup()
  window.api = originalApi
  replaceRuntimeEnvironmentRevisions([])
  useAppStore.setState(useAppStore.getInitialState(), true)
  call.mockReset()
})

it('shares one picked-host preflight and retries the pane without showing store data', async () => {
  seedStore()
  let reachable = false
  call.mockImplementation(async (_, method) => {
    if (method === 'preflight.check') {
      if (!reachable) {
        throw new Error('offline')
      }
      return {
        git: { installed: true },
        gh: { installed: false, authenticated: false },
        gitea: {
          configured: true,
          authenticated: true,
          account: 'picked-account',
          baseUrl: null,
          tokenConfigured: true
        }
      }
    }
    return { settings: {} }
  })
  const { unmount } = render(
    <TooltipProvider>
      <IntegrationsPane hostScope={scope} />
    </TooltipProvider>
  )
  const providerRead = () => call.mock.calls.filter(([, method]) => method === 'preflight.check')
  await waitFor(() => expect(screen.getAllByText(/Couldn't reach/)).toHaveLength(2))
  expect(screen.queryByText(/store-account/)).toBeNull()
  expect(providerRead()).toEqual([
    [
      scope.target,
      'preflight.check',
      { force: false },
      { signal: expect.any(AbortSignal), timeoutMs: 15_000 }
    ]
  ])

  reachable = true
  const gitHub = document.getElementById('integrations-github')!
  fireEvent.click(within(gitHub).getByRole('button', { name: /GitHub/ }))
  fireEvent.click(within(gitHub).getByRole('button', { name: 'Re-check' }))
  await screen.findByText('picked-account · Pull requests and commit statuses')
  expect(screen.queryByText(/Couldn't reach/)).toBeNull()
  expect(providerRead()).toHaveLength(2)
  expect(providerRead()[1]?.[2]).toEqual({ force: true })
  const signal = providerRead()[1]?.[3]?.signal
  unmount()
  expect(signal?.aborted).toBe(true)
})

it('ignores stale picked preflight recheck callbacks after switching hosts', async () => {
  const localCheck = vi.fn(async () => ({
    git: { installed: true },
    gh: { installed: true, authenticated: true },
    gitea: {
      configured: true,
      authenticated: true,
      account: 'account-local',
      baseUrl: null,
      tokenConfigured: true
    }
  }))
  window.api = {
    ...originalApi,
    preflight: { ...originalApi?.preflight, check: localCheck }
  }
  call.mockImplementation(async (target, method) => {
    if (method === 'preflight.check') {
      const id =
        typeof target === 'object' && target !== null && 'environmentId' in target
          ? String(target.environmentId)
          : 'unknown'
      return {
        git: { installed: true },
        gh: { installed: true, authenticated: true },
        gitea: {
          configured: true,
          authenticated: true,
          account: `account-${id}`,
          baseUrl: null,
          tokenConfigured: true
        }
      }
    }
    throw new Error(method)
  })
  let latest: PreflightCardStatuses | undefined
  function Harness({ hostScope }: { hostScope: SettingsHostScope }): null {
    latest = usePickedPreflightCardStatuses(hostScope)
    return null
  }
  const hostA: SettingsHostScope = { target: { kind: 'local' }, available: true }
  const hostB: SettingsHostScope = {
    target: { kind: 'environment', environmentId },
    available: true
  }
  const { rerender } = render(<Harness hostScope={hostA} />)
  await waitFor(() => expect(latest?.statuses.giteaAccount).toBe('account-local'))
  const staleRefresh = latest!.refresh

  rerender(<Harness hostScope={hostB} />)
  await waitFor(() => expect(latest?.statuses.giteaAccount).toBe(`account-${environmentId}`))
  const localCallsBefore = localCheck.mock.calls.length
  const remoteCallsBefore = call.mock.calls.length

  act(() => staleRefresh())
  expect(localCheck.mock.calls.length).toBe(localCallsBefore)
  expect(call.mock.calls.length).toBe(remoteCallsBefore)
  expect(latest?.statuses.giteaAccount).toBe(`account-${environmentId}`)
})
