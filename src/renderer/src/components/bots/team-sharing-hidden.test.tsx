// @vitest-environment happy-dom
// Sharing shows only once main says this account has it: before it answers (launch, sign-in loading),
// signed out, offline or switched off, teammates' workspaces and the person filters stay hidden,
// whatever share list is stored; switching off live takes them away.
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'
import { LinkedAccountsSettings } from '@/components/settings/accounts/orca/LinkedAccountsSettings'
import { PairedServerAgentAccessSection } from '@/components/settings/bots/PairedServerAgentAccessSwitch'
import { useAppStore } from '@/store/index'
import { publishBots } from '@/lib/bot-catalog-snapshot'
import { setLocalRuntimeCapabilitiesForTests } from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import { offerTeamSharing } from '@/runtime/hosts/shared-bot-hosts/team-sharing-offered.test-fixture'
import {
  useCanViewTeammates,
  viewTeammateWorkspace
} from '@/runtime/teammate-view/teammate-view-owner'
import { useTeammateViewLifetime } from '@/runtime/teammate-view/teammate-view-lifetime'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { SESSION_TABS_PERSON_LIST_RUNTIME_CAPABILITY } from '../../../../shared/remote-runtime/protocol/session-tabs-runtime-capabilities'
import type { Bot } from '../../../../shared/bot-types'
import { useBotPeoplePick } from './BotPersonPickItems'
import { BotSidebarOptionsMenu } from './BotSidebarOptionsMenu'
import BotChatsPanel from './BotChatsPanel'

const bot: Bot = {
  id: 'agent-1',
  name: 'Atlas',
  hostId: LOCAL_EXECUTION_HOST_ID,
  folder: 'atlas',
  folderWorkspaceId: 'home-1',
  agent: 'claude',
  avatar: null,
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  shares: [
    {
      kind: 'account',
      shareId: 'share-1',
      accountId: 'acct-mate',
      name: 'Maya',
      email: 'maya@example.com',
      addedAt: 1,
      acceptedAt: 2
    }
  ],
  slack: null,
  linear: null,
  github: null,
  chatSessionId: null,
  createdAt: 1,
  updatedAt: 1
}

let stopSharing = (): void => {}
beforeEach(() => {
  useAppStore.setState(useAppStore.getInitialState(), true)
  useAppStore.getState().setActiveWorktree('folder:home-1', LOCAL_EXECUTION_HOST_ID)
  setLocalRuntimeCapabilitiesForTests([SESSION_TABS_PERSON_LIST_RUNTIME_CAPABILITY])
  vi.stubGlobal('api', {
    ...window.api,
    runtime: {
      ...window.api?.runtime,
      call: vi.fn(async () => ({ ok: false, error: { code: 'unavailable', message: 'test' } })),
      subscribe: vi.fn(async () => ({ unsubscribe: vi.fn() }))
    }
  })
  publishBots([bot])
})

afterEach(() => {
  cleanup()
  stopSharing()
  stopSharing = () => {}
  publishBots([])
  setLocalRuntimeCapabilitiesForTests(null)
  vi.unstubAllGlobals()
})

function mountChats() {
  return render(
    <TooltipProvider>
      <BotChatsPanel />
    </TooltipProvider>
  )
}

it('shows no sharing controls before main answers, then all of them once on, and none once switched off', async () => {
  const people = renderHook(() => ({
    canView: useCanViewTeammates(bot),
    itemsPeople: useBotPeoplePick(bot)
  }))
  mountChats()
  // At launch, before main has said anything: fail closed on every sharing surface, though the
  // stored share list names Maya.
  expect(people.result.current.canView).toBe(false)
  expect(people.result.current.itemsPeople).toBeNull()
  expect(screen.queryByRole('button', { name: /Filter by person/ })).toBeNull()

  const sharing = await act(async () => offerTeamSharing())
  stopSharing = sharing.stop
  expect(people.result.current.canView).toBe(true)
  expect(people.result.current.itemsPeople).not.toBeNull()
  expect(screen.getByRole('button', { name: /Filter by person/ })).toBeTruthy()

  act(() => sharing.publish({ hosts: [], sharing: false, requests: [] }))
  expect(people.result.current).toEqual({ canView: false, itemsPeople: null })
  expect(screen.queryByRole('button', { name: /Filter by person/ })).toBeNull()
})

it('leaves a teammate’s workspace for the owner’s own when sharing is switched off', async () => {
  const sharing = await act(async () => offerTeamSharing())
  stopSharing = sharing.stop
  renderHook(() => useTeammateViewLifetime())
  act(() => viewTeammateWorkspace(bot, 'acct-mate', 'people-row'))
  expect(useAppStore.getState().activeWorktreeId).not.toBe('folder:home-1')

  act(() => sharing.publish({ hosts: [], sharing: false, requests: [] }))
  expect(useAppStore.getState().activeWorktreeId).toBe('folder:home-1')
})

it('hides Hide shared agents and makes zero Linked accounts calls when off, and shows both when allow-listed', async () => {
  useAppStore.setState({
    botSidebarView: { ...useAppStore.getState().botSidebarView, hideSharedBots: true }
  })
  const rpcCalls: string[] = []
  vi.stubGlobal('api', {
    ...window.api,
    runtime: {
      ...window.api?.runtime,
      call: vi.fn(async ({ method }: { method: string }) => {
        rpcCalls.push(method)
        if (method === 'bots.links.list') {
          return { ok: true, result: { ok: true, value: { links: [] } } }
        }
        return { ok: false, error: { code: 'unavailable', message: 'test' } }
      }),
      subscribe: vi.fn(async () => ({ unsubscribe: vi.fn() }))
    }
  })

  render(
    <TooltipProvider>
      <ConfirmationDialogProvider>
        <BotSidebarOptionsMenu entries={[]} />
        <LinkedAccountsSettings hostId={LOCAL_EXECUTION_HOST_ID} hostName={null} />
      </ConfirmationDialogProvider>
    </TooltipProvider>
  )

  // Persisted hideSharedBots does not count toward active filters when sharing is off.
  expect(screen.getByRole('button', { name: 'Bot options' })).toBeTruthy()
  expect(rpcCalls).not.toContain('bots.links.list')

  // Turn gate ON (allow-listed account): team sharing surfaces appear.
  const sharing = await act(async () => offerTeamSharing())
  stopSharing = sharing.stop
  expect(screen.getByRole('button', { name: /Bot options \(1 filter/ })).toBeTruthy()
  await waitFor(() => expect(rpcCalls).toContain('bots.links.list'))
  // Turn gate OFF again.
  act(() => sharing.publish({ hosts: [], sharing: false, requests: [] }))
  expect(screen.getByRole('button', { name: 'Bot options' })).toBeTruthy()
})

it('keeps server-to-client messaging switches visible whether team sharing is off or on', async () => {
  const onChange = vi.fn()
  const servers = [
    {
      environmentId: 'env-server-1',
      serverName: 'Studio Mac',
      serverKey: 'key-1',
      platform: 'darwin' as const,
      access: 'allowed' as const,
      supported: true
    }
  ]
  render(
    <TooltipProvider>
      <PairedServerAgentAccessSection servers={servers} onChange={onChange} />
    </TooltipProvider>
  )
  // Gate unknown / off: server-to-client messaging switch stays visible and interactive.
  expect(screen.getByText('Messages from other computers')).toBeTruthy()
  expect(
    screen.getByRole('switch', { name: 'Always allow agents on Studio Mac to message bots here' })
  ).toBeTruthy()

  // Gate on: still visible.
  const sharing = await act(async () => offerTeamSharing())
  stopSharing = sharing.stop
  expect(
    screen.getByRole('switch', { name: 'Always allow agents on Studio Mac to message bots here' })
  ).toBeTruthy()

  // Gate off: still visible.
  act(() => sharing.publish({ hosts: [], sharing: false, requests: [] }))
  expect(
    screen.getByRole('switch', { name: 'Always allow agents on Studio Mac to message bots here' })
  ).toBeTruthy()
})
