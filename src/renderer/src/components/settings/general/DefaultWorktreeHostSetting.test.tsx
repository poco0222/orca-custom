// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { PublicKnownRuntimeEnvironment } from '../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { toRelayedWslHostEnvironmentId } from '../../../../../shared/remote-runtime/relay/relayed-wsl-host-id'
import { setRelayedWslHosts } from '../../../../../shared/remote-runtime/relay/relayed-wsl-hosts'
import { useAppStore } from '@/store'
import { TooltipProvider } from '@/components/ui/tooltip'
import { DefaultWorktreeHostSetting } from './DefaultWorktreeHostSetting'

function server(
  id: string,
  fields: Partial<PublicKnownRuntimeEnvironment> = {}
): PublicKnownRuntimeEnvironment {
  return {
    id,
    name: id,
    createdAt: 1,
    updatedAt: 1,
    lastUsedAt: null,
    runtimeId: null,
    endpoints: [],
    preferredEndpointId: 'none',
    ...fields
  }
}

const OLD_SERVER = server('old-server')
const LINKED_SERVER = server('linked-server', {
  source: 'manual',
  connectionDependency: 'ssh-tunnel'
})

beforeEach(() => {
  useAppStore.setState({
    runtimeEnvironments: [OLD_SERVER, LINKED_SERVER],
    sshTargetLabels: new Map([['builder', 'builder']])
  })
})

afterEach(() => {
  cleanup()
  setRelayedWslHosts([])
})

function renderSetting(defaultWorktreeHostId: ExecutionHostId | null) {
  const updateSettings = vi.fn()
  const view = (hostId: ExecutionHostId | null) => (
    <TooltipProvider>
      <DefaultWorktreeHostSetting
        settings={{ ...getDefaultSettings('/tmp/fixture-home'), defaultWorktreeHostId: hostId }}
        updateSettings={updateSettings}
      />
    </TooltipProvider>
  )
  const { rerender } = render(view(defaultWorktreeHostId))
  return { updateSettings, save: (hostId: ExecutionHostId | null) => rerender(view(hostId)) }
}

const trigger = () =>
  screen.getByRole('combobox', { name: 'Default host for new worktrees', expanded: false })
const openPicker = () => fireEvent.click(trigger())
const option = (name: string | RegExp) => screen.queryByRole('option', { name })

it('does not offer servers paired by access link as a new default', () => {
  renderSetting(null)
  openPicker()
  expect(option(/old-server/)).toBeNull()
  expect(option(/linked-server/)).toBeNull()
  expect(option(/builder/)).toBeTruthy()
})

it('shows a saved old server by name, and drops it once the default moves back to local', () => {
  const { updateSettings, save } = renderSetting('runtime:old-server')
  expect(trigger().textContent).toBe('old-server')
  openPicker()
  expect(option(/old-server/)).toBeTruthy()
  expect(option(/unavailable/)).toBeNull()
  expect(option(/linked-server/)).toBeNull()
  expect(updateSettings).not.toHaveBeenCalled()

  const local = screen
    .getAllByRole('option')
    .find((row) => row.getAttribute('data-value') === 'local')
  fireEvent.click(local!)
  expect(updateSettings).toHaveBeenCalledExactlyOnceWith({ defaultWorktreeHostId: 'local' })

  save('local')
  openPicker()
  expect(option(/old-server/)).toBeNull()
})

it('lets a saved old server go back to Automatic', () => {
  const { updateSettings } = renderSetting('runtime:old-server')
  openPicker()
  fireEvent.click(option(/Automatic/)!)
  expect(updateSettings).toHaveBeenCalledExactlyOnceWith({ defaultWorktreeHostId: null })
})

it('has nothing to choose when old servers are the only other hosts', () => {
  useAppStore.setState({ sshTargetLabels: new Map() })
  renderSetting(null)
  expect(screen.queryByRole('combobox')).toBeNull()
})

it('still offers direct SSH, managed SSH and WSL, and WSL relayed through an old server', () => {
  const relayedId = toRelayedWslHostEnvironmentId({
    pairedEnvironmentId: 'old-server',
    hostEnvironmentId: 'wsl'
  })
  useAppStore.setState({
    runtimeEnvironments: [
      OLD_SERVER,
      server('managed-server', {
        orcadDeployment: {
          sshTargetId: 'managed-target',
          sshTargetGeneration: 1,
          localPort: 6768,
          remotePort: 6768
        }
      }),
      server('managed-wsl', {
        orcadDeployment: { kind: 'wsl', distro: 'Ubuntu', localPort: 6769, remotePort: 6768 }
      }),
      server('throwaway-vm', { source: 'ephemeral-vm' })
    ],
    sshTargetLabels: new Map([
      ['builder', 'builder'],
      ['managed-target', 'managed-machine']
    ])
  })
  setRelayedWslHosts([
    {
      environmentId: relayedId,
      pairedEnvironmentId: 'old-server',
      pairedName: 'old-server',
      label: 'Ubuntu',
      distro: 'Ubuntu',
      relay: 'ready'
    }
  ])
  const { updateSettings } = renderSetting(null)
  openPicker()
  expect(option('old-server')).toBeNull()
  // VMs were never offered here; their own flow picks them.
  expect(option(/throwaway-vm/)).toBeNull()
  expect(option(/builder/)).toBeTruthy()
  expect(option(/managed-wsl/)).toBeTruthy()
  expect(option(/Ubuntu on old-server/)).toBeTruthy()
  fireEvent.click(option(/managed-machine/)!)
  expect(updateSettings).toHaveBeenCalledExactlyOnceWith({
    defaultWorktreeHostId: 'runtime:managed-server'
  })
})
