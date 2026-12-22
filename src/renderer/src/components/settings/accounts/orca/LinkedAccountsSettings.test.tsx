// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { CONNECTOR_SIGN_IN_ON_PHONE_RUNTIME_CAPABILITY } from '../../../../../../shared/bot-runtime-capabilities'
import type { ConnectorLink } from '../../../../../../shared/connectors/connector-links-contract'
import { toRuntimeExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { replaceRuntimeEnvironmentRevisions } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { createCompatibleRuntimeStatusResponse } from '@/runtime/rpc/testing/runtime-compatibility-test-fixture'
import { LinkedAccountsSettings } from './LinkedAccountsSettings'
import { installSharedBotHostCatalog } from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'

const mocks = vi.hoisted(() => ({ call: vi.fn(), readStatus: vi.fn() }))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: mocks.call }))
vi.mock('@/runtime/rpc/compatibility/runtime-compatibility-probe', () => ({
  getRuntimeEnvironmentStatus: mocks.readStatus
}))

const link = (fields: Partial<ConnectorLink>): ConnectorLink => ({
  source: 'github',
  workspaceId: 'github.com',
  workspaceName: '',
  userId: '7',
  name: 'mara-lin',
  linkedAt: 3,
  ...fields
})
const LINKS = [
  // An older host still lists a service this app no longer connects.
  link({
    source: 'slack',
    workspaceId: 'T1',
    workspaceName: 'Northwind',
    userId: 'U1',
    name: 'Mara'
  }),
  link({}),
  link({ userId: '8', name: 'mara-work' })
]
const SERVER = toRuntimeExecutionHostId('env_lab')

let uninstallCatalog = (): void => {}

/** This account's Orca Cloud, as main reports whether it takes shares. */
async function cloudTakesShares(sharing: boolean): Promise<void> {
  uninstallCatalog()
  Reflect.set(window, 'api', {
    sharedBotHosts: {
      list: async () => ({ hosts: [], sharing }),
      onChanged: () => () => {}
    }
  })
  await act(async () => {
    uninstallCatalog = installSharedBotHostCatalog()
  })
}

beforeEach(async () => {
  replaceRuntimeEnvironmentRevisions([{ id: 'env_lab', createdAt: 1, pairingRevision: 4 }])
  mocks.readStatus.mockResolvedValue({
    ...createCompatibleRuntimeStatusResponse('env_lab').result,
    capabilities: [CONNECTOR_SIGN_IN_ON_PHONE_RUNTIME_CAPABILITY]
  })
  await cloudTakesShares(true)
})

afterEach(() => {
  cleanup()
  mocks.call.mockReset()
  uninstallCatalog()
  Reflect.deleteProperty(window, 'api')
})

/** The server answers its links list and unlinks; other connector reads fail quietly. */
function serve(): { method: string; params: unknown }[] {
  const asked: { method: string; params: unknown }[] = []
  mocks.call.mockImplementation(async (target: unknown, method: string, params: unknown) => {
    expect(target).toEqual({ kind: 'environment', environmentId: 'env_lab' })
    asked.push({ method, params })
    if (method === 'bots.connect.start') {
      return { ok: false, error: 'signed_out' }
    }
    if (method === 'bots.links.list') {
      return { ok: true, value: { links: LINKS } }
    }
    return method === 'bots.links.unlink' ? { ok: true } : { ok: false, error: 'failed' }
  })
  return asked
}

function show(): void {
  render(
    <TooltipProvider>
      <LinkedAccountsSettings hostId={SERVER} hostName="Lab server" />
    </TooltipProvider>
  )
}

describe('Linked accounts', () => {
  it('stays hidden, and asks nothing, on a cloud that doesn’t take shares', async () => {
    serve()
    await cloudTakesShares(false)
    show()
    await act(async () => {})
    expect(screen.queryByText('Linked accounts')).toBeNull()
    expect(mocks.call).not.toHaveBeenCalled()
  })

  it("lists a paired server's GitHub links, and no removed service", async () => {
    serve()
    show()
    expect(await screen.findByText('mara-lin')).toBeTruthy()
    expect(screen.getByText('mara-work')).toBeTruthy()
    expect(screen.queryByText('Slack · Northwind')).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Unlink' })).toHaveLength(2)
  })

  it('unlinks one link only after the confirm', async () => {
    const asked = serve()
    show()
    await screen.findByText('mara-work')
    fireEvent.click(screen.getAllByRole('button', { name: 'Unlink' })[1]!)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Unlink mara-work on GitHub?')).toBeTruthy()
    expect(asked.some(({ method }) => method === 'bots.links.unlink')).toBe(false)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Unlink' }))
    await waitFor(() =>
      expect(asked).toContainEqual({
        method: 'bots.links.unlink',
        params: { source: 'github', workspaceId: 'github.com', userId: '8' }
      })
    )
  })

  it('offers another GitHub account alone in the Link account menu', async () => {
    const asked = serve()
    show()
    await screen.findByText('mara-lin')
    fireEvent.keyDown(screen.getByRole('button', { name: 'Link account' }), { key: 'Enter' })
    const items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual(['GitHubAnother account'])
    fireEvent.click(items[0]!)
    await waitFor(() =>
      expect(asked).toContainEqual({
        method: 'bots.connect.start',
        params: { source: 'github', switchAccount: true, returnTo: 'client' }
      })
    )
  })
})
