import { defineFixture } from '@/component-fixtures/component-fixture'
import { DesktopPairingNotificationCard } from './DesktopPairingNotificationToast'

const noop = (): void => {}
const resolveTrue = (): Promise<boolean> => Promise.resolve(true)

export const cliOffer = defineFixture({
  width: 416,
  render: () => (
    <div className="notification-card-stack p-4">
      <DesktopPairingNotificationCard
        notification={{
          kind: 'cli-offer-created',
          deviceId: 'dev-cli-1',
          scope: 'runtime',
          createdAt: 1_760_000_000_000
        }}
        onManage={noop}
        onRevoke={resolveTrue}
        onDismiss={noop}
      />
    </div>
  )
})

export const devicePairedLocal = defineFixture({
  width: 416,
  render: () => (
    <div className="notification-card-stack p-4">
      <DesktopPairingNotificationCard
        notification={{
          kind: 'device-paired',
          deviceId: 'dev-laptop-1',
          deviceName: 'Work laptop',
          scope: 'runtime',
          source: 'private',
          pairedAt: 1_760_000_000_000
        }}
        onManage={noop}
        onRevoke={resolveTrue}
        onDismiss={noop}
      />
    </div>
  )
})

export const devicePairedRuntimeLoopback = defineFixture({
  width: 416,
  render: () => (
    <div className="notification-card-stack p-4">
      <DesktopPairingNotificationCard
        notification={{
          kind: 'device-paired',
          deviceId: 'dev-loopback-1',
          deviceName: 'Remote Orca',
          scope: 'runtime',
          source: 'loopback',
          pairedAt: 1_760_000_000_000
        }}
        onManage={noop}
        onRevoke={resolveTrue}
        onDismiss={noop}
      />
    </div>
  )
})

export const revoked = defineFixture({
  width: 416,
  render: () => (
    <div className="notification-card-stack p-4">
      <DesktopPairingNotificationCard
        notification={{
          kind: 'device-paired',
          deviceId: 'dev-loopback-1',
          deviceName: 'Remote Orca',
          scope: 'runtime',
          source: 'loopback',
          pairedAt: 1_760_000_000_000
        }}
        initialStatus="revoked"
        onManage={noop}
        onRevoke={resolveTrue}
        onDismiss={noop}
      />
    </div>
  )
})
