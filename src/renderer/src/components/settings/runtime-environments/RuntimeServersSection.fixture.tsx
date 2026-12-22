import type { PublicKnownRuntimeEnvironment } from '../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import type { RuntimeEnvironmentStatus } from '../../../../../shared/remote-runtime/host-status/runtime-host-status'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import type { RemoteServerUpdateEntry } from '../../../../../shared/remote-runtime/host-updates/remote-server-update-coordinator'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { SettingsSection } from '../section-layout/SettingsSection'
import { RuntimeServersPageProvider } from './runtime-servers-page-context'
import { RuntimeServerListHeader } from './server-rows/runtime-server-list-header'
import { RuntimeServerList } from './server-rows/runtime-server-list'
import { RuntimeDefaultHostFallback } from './catalog/runtime-default-host-fallback'
import { LOCAL_RUNTIME_VALUE, NO_RUNTIME_VALUE } from './catalog/runtime-environment-selection'
import type { ManagedServerCatalog } from './managed-servers/use-managed-server-catalog'
import type { RuntimeHostDetails } from './catalog/runtime-environment-host-details'

const LONG_NAME = 'shared-build-server-for-the-integration-test-farm-west-rack-07'

function environment(id: string, name: string, address: string): PublicKnownRuntimeEnvironment {
  return {
    id,
    name,
    createdAt: 1,
    updatedAt: 1,
    lastUsedAt: null,
    runtimeId: null,
    endpoints: [{ id: `${id}-ws`, kind: 'websocket', label: 'WebSocket', endpoint: address }],
    preferredEndpointId: `${id}-ws`
  }
}

const servers = [
  environment('dev-box', 'dev-box', 'ws://192.0.2.12:6768'),
  environment('gpu-runner', 'gpu-runner', 'ws://192.0.2.13:6768'),
  environment('home-desktop', 'home-desktop', 'ws://192.0.2.14:6768')
]

function update(
  server: PublicKnownRuntimeEnvironment,
  phase: RemoteServerUpdateEntry['phase']
): RemoteServerUpdateEntry {
  return {
    environmentId: server.id,
    name: server.name,
    phase,
    currentVersion: '1.8.0',
    targetVersion: '1.9.0',
    progress: phase === 'downloading' ? 0.4 : null,
    runtimeId: null,
    liveTabCount: 0,
    liveLeafCount: 0,
    support: null,
    error: null
  }
}

function updates(
  list: PublicKnownRuntimeEnvironment[],
  phases: RemoteServerUpdateEntry['phase'][]
): Map<string, RemoteServerUpdateEntry> {
  return new Map(list.map((server, index) => [server.id, update(server, phases[index])]))
}

const managedCatalog: ManagedServerCatalog = {
  api: undefined,
  targets: [],
  emptyTargets: [],
  pending: [],
  loadFailed: false,
  resumingId: null,
  reload: async () => {},
  resume: async () => {}
}

const connected: RuntimeHostDetails = {
  status: 'ready',
  runtimeStatus: null,
  compatibility: { kind: 'ok', clientProtocolVersion: 1, serverProtocolVersion: 1 },
  error: null
}

const NO_DETAILS: Record<string, RuntimeHostDetails> = {}

function Section({
  environments,
  remoteServerUpdates,
  running = false,
  web = false,
  details = NO_DETAILS,
  activeId = null
}: {
  environments: PublicKnownRuntimeEnvironment[]
  remoteServerUpdates: Map<string, RemoteServerUpdateEntry>
  running?: boolean
  web?: boolean
  details?: Record<string, RuntimeHostDetails>
  activeId?: string | null
}): React.JSX.Element {
  return (
    <SettingsSection
      id="servers"
      forceVisible
      title="Remote Orca servers"
      description={web ? 'Connect to a saved Orca server.' : 'Work on another machine from here.'}
      fullWidthDescriptionOnNarrow
    >
      <div className="space-y-6">
        <div className="space-y-2">
          <RuntimeServerListHeader />
          <RuntimeServerList
            environments={environments}
            detailsByEnvironmentId={Object.fromEntries(
              environments.map((server) => [server.id, details[server.id] ?? connected])
            )}
            activeRuntimeEnvironmentId={activeId}
            remoteServerUpdates={remoteServerUpdates}
            remoteServerUpdatesRunning={running}
            connectingId={null}
            switchingValue={null}
            disconnectingId={null}
            removingId={null}
            isBusy={false}
            managedCatalog={managedCatalog}
            onConnect={() => {}}
            onDisconnect={() => {}}
            onRemove={() => {}}
            onMakeDefault={() => {}}
            onMakeLocalDefault={web ? undefined : () => {}}
            onCheckForUpdates={() => {}}
            onRecheck={() => {}}
            rechecking={false}
            onChanged={() => {}}
          />
          <RuntimeDefaultHostFallback
            allowLocalRuntime={!web}
            activeValue={activeId ?? (web ? NO_RUNTIME_VALUE : LOCAL_RUNTIME_VALUE)}
            environments={environments}
            isBusy={false}
            onUseThisComputer={() => {}}
          />
        </div>
      </div>
    </SettingsSection>
  )
}

function revokedStatus(environmentId: string): RuntimeEnvironmentStatus {
  return {
    status: null,
    checkedAt: 1,
    snapshot: {
      environmentId,
      pairingRevision: 1,
      sequence: 1,
      checkedAt: 1,
      status: null,
      verification: 'blocked',
      blockedReason: 'access-revoked',
      transport: 'ready'
    }
  }
}

function sectionFixture({
  environments = servers,
  phases = ['available', 'available', 'current'],
  running = false,
  width = 720,
  web = false,
  clientVersion,
  details,
  activeId = null,
  revokedIds = [],
  savedOnly = []
}: {
  environments?: PublicKnownRuntimeEnvironment[]
  phases?: RemoteServerUpdateEntry['phase'][]
  running?: boolean
  width?: number
  web?: boolean
  clientVersion?: string
  details?: Record<string, RuntimeHostDetails>
  activeId?: string | null
  revokedIds?: string[]
  /** Saved hosts the list filters out, such as a WSL default. */
  savedOnly?: PublicKnownRuntimeEnvironment[]
}): ReturnType<typeof defineFixture> {
  const remoteServerUpdates = updates(environments, phases)
  if (clientVersion) {
    for (const entry of remoteServerUpdates.values()) {
      entry.clientVersion = clientVersion
    }
  }
  return defineFixture({
    width,
    store: {
      remoteServerUpdates,
      remoteServerUpdatesRunning: running,
      runtimeEnvironments: [...environments, ...savedOnly],
      runtimeEnvironmentCatalogHydrated: true,
      runtimeStatusByEnvironmentId: new Map(revokedIds.map((id) => [id, revokedStatus(id)])),
      settings: getDefaultSettings('/tmp')
    },
    render: () => (
      <RuntimeServersPageProvider>
        <Section
          environments={environments}
          remoteServerUpdates={remoteServerUpdates}
          running={running}
          web={web}
          details={details}
          activeId={activeId}
        />
      </RuntimeServersPageProvider>
    )
  })
}

const disconnectedDetails: RuntimeHostDetails = {
  status: 'error',
  runtimeStatus: null,
  compatibility: null,
  error: null
}
const unreachableDetails: RuntimeHostDetails = {
  ...disconnectedDetails,
  error: 'connect ECONNREFUSED 192.0.2.13:6768'
}
const wslDefault: PublicKnownRuntimeEnvironment = {
  ...environment('wsl-ubuntu', 'Ubuntu (WSL)', 'ws://192.0.2.16:6768'),
  orcadDeployment: { kind: 'wsl', distro: 'Ubuntu', localPort: 6768, remotePort: 6768 }
}

export const twoUpdates = sectionFixture({})
export const updating = sectionFixture({
  phases: ['downloading', 'queued', 'current'],
  running: true
})
export const oneUpdate = sectionFixture({ phases: ['available', 'current', 'current'] })
export const failedUpdate = sectionFixture({ phases: ['failed', 'current', 'current'] })
export const noUpdates = sectionFixture({ phases: ['current', 'current', 'current'] })
export const noServers = sectionFixture({ environments: [] })
export const disconnected = sectionFixture({
  phases: ['current', 'current', 'current'],
  details: { 'gpu-runner': disconnectedDetails }
})
export const unreachable = sectionFixture({
  phases: ['current', 'current', 'current'],
  details: { 'gpu-runner': unreachableDetails }
})
export const revoked = sectionFixture({ revokedIds: ['home-desktop'] })
export const defaultServer = sectionFixture({ activeId: 'dev-box' })
export const unlistedDefault = sectionFixture({ activeId: wslDefault.id, savedOnly: [wslDefault] })
export const missingDefault = sectionFixture({ activeId: 'retired-server' })
const longNameServers = [
  environment('long', LONG_NAME, 'ws://192.0.2.15:6768'),
  ...servers.slice(1)
]
export const longServerName = sectionFixture({ environments: longNameServers })
const manyServers = [
  ...servers,
  ...Array.from({ length: 9 }, (_, index) => {
    const name = `test-runner-${index + 1}`
    return environment(name, name, `ws://192.0.2.${index + 20}:6768`)
  })
]
const longListOptions = {
  environments: manyServers,
  phases: manyServers.map((_, index) => (index < 2 ? 'available' : 'current'))
} satisfies Parameters<typeof sectionFixture>[0]
export const longServerList = sectionFixture(longListOptions)
// The 600px window has a 280px sidebar, 64px of gutters and up to 12px for the scrollbar.
// The fixture frame adds 32px of padding around the resulting 244px settings column.
const settingsMinimumWidth = 276
const settings248Width = 280
export const ownerAt248 = sectionFixture({ width: settings248Width })
export const noServersAt248 = sectionFixture({ width: settings248Width, environments: [] })
export const noUpdatesAt248 = sectionFixture({
  width: settings248Width,
  phases: ['current', 'current', 'current']
})
export const disconnectedAt248 = sectionFixture({
  width: settings248Width,
  phases: ['current', 'current', 'current'],
  details: { 'gpu-runner': disconnectedDetails }
})
export const revokedAt248 = sectionFixture({
  width: settings248Width,
  revokedIds: ['home-desktop']
})
export const updatingAt248 = sectionFixture({
  width: settings248Width,
  phases: ['downloading', 'queued', 'current'],
  running: true
})
export const settingsMinimum = sectionFixture({ width: settingsMinimumWidth })
export const minimumLongServerList = sectionFixture({
  ...longListOptions,
  width: settingsMinimumWidth
})
export const minimumNoServers = sectionFixture({ width: settingsMinimumWidth, environments: [] })
export const minimumRevoked = sectionFixture({
  width: settingsMinimumWidth,
  revokedIds: ['home-desktop'],
  details: { 'gpu-runner': disconnectedDetails }
})
export const minimumLongServerName = sectionFixture({
  width: settingsMinimumWidth,
  environments: longNameServers,
  activeId: 'long'
})
export const minimumUnlistedDefault = sectionFixture({
  width: settingsMinimumWidth,
  activeId: wslDefault.id,
  savedOnly: [wslDefault]
})
export const webSettingsMinimum = sectionFixture({ width: settingsMinimumWidth, web: true })
export const narrowest = sectionFixture({ width: 248, environments: longNameServers })
export const narrow = sectionFixture({ width: 440 })
export const addLabelShort = sectionFixture({ width: 330 })
export const compactVersionSkew = sectionFixture({
  width: 248,
  environments: servers.slice(0, 1),
  phases: ['current'],
  clientVersion: '1.7.0'
})
function openMenu(selector: string): (frame: HTMLElement) => void {
  return (frame) => {
    frame
      .querySelector<HTMLButtonElement>(selector)
      ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
  }
}
// The label is translated; the header's only menu button is not.
const openAddServerMenu = openMenu(
  '[data-settings-section="remote-server-updates"] button[aria-haspopup="menu"]'
)
export const addServerMenu = defineFixture({
  ...sectionFixture({}),
  interact: openAddServerMenu
})
export const minimumAddServerMenu = defineFixture({
  ...sectionFixture({ width: settingsMinimumWidth }),
  interact: openAddServerMenu
})
export const addServerMenuAt248 = defineFixture({
  ...sectionFixture({ width: settings248Width }),
  interact: openAddServerMenu
})
export const defaultServerMenu = defineFixture({
  ...sectionFixture({ activeId: 'dev-box' }),
  interact: openMenu('button[aria-label="More actions for dev-box"]')
})
export const failedUpdateMenu = defineFixture({
  ...sectionFixture({ phases: ['failed', 'current', 'current'] }),
  interact: openMenu('button[aria-label="More actions for dev-box"]')
})
