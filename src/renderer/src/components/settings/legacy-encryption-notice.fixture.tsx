import { defineFixture } from '../../component-fixtures/component-fixture'
import { PairedPhoneList } from './existing-access/PairedPhoneList'
import { RuntimeAccessGrantList } from './existing-access/RuntimeAccessGrantList'

const day = Date.UTC(2026, 10, 1)

export const pairedPhones = defineFixture({
  width: 480,
  render: () => (
    <PairedPhoneList
      revokingDeviceId={null}
      onRevoke={() => {}}
      devices={[
        { deviceId: 'a', name: 'Pixel 9', pairedAt: day, lastSeenAt: day },
        {
          deviceId: 'b',
          name: 'iPhone 15',
          pairedAt: day,
          lastSeenAt: day,
          usesLegacyEncryption: true
        }
      ]}
    />
  )
})

export const accessLinks = defineFixture({
  width: 480,
  render: () => (
    <RuntimeAccessGrantList
      revokingGrantId={null}
      onRevoke={() => {}}
      grants={[
        { deviceId: 'l1', name: 'Work laptop', createdAt: day, lastSeenAt: day },
        {
          deviceId: 'l2',
          name: 'Build server CLI',
          createdAt: day,
          lastSeenAt: day,
          usesLegacyEncryption: true
        }
      ]}
    />
  )
})
