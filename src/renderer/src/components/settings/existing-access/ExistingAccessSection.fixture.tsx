import { defineFixture } from '../../../component-fixtures/component-fixture'
import { ConfirmationDialogProvider } from '../../dismiss/confirmation/confirmation-dialog'
import { ExistingAccessSection } from './ExistingAccessSection'

const day = Date.UTC(2026, 10, 1)

function sectionFixture({
  oldDevices = 0,
  links = 0,
  fails = false,
  width = 720
}: {
  oldDevices?: number
  links?: number
  fails?: boolean
  width?: number
}): ReturnType<typeof defineFixture> {
  return defineFixture({
    width,
    setup: () => {
      let devices = Array.from({ length: oldDevices }, (_, index) => ({
        deviceId: `old-device-${index}`,
        name: `Device ${index + 1}`,
        pairedAt: day,
        lastSeenAt: day
      }))
      let grants = Array.from({ length: links }, (_, index) => ({
        deviceId: `link-${index}`,
        name: `Laptop ${index + 1}`,
        createdAt: day,
        lastSeenAt: index === 0 ? day : null
      }))
      // Their own fixture shows these; none are left here.
      window.api.minimaxCredentials.getStatus = async () => ({
        configured: false,
        apiKeyConfigured: false,
        cookieConfigured: false,
        apiKeyProtection: null,
        cookieProtection: null
      })
      window.api.zcodePlanCredentials.getStatus = async () => ({
        apiKeyConfigured: false,
        zcodeCliConfigured: false,
        apiKeyProtection: null
      })
      window.api.opencodeGoCredentials.getStatus = async () => ({ apiKeyConfigured: false })
      window.api.mobile.onDevicesChanged = () => () => {}
      window.api.mobile.listDevices = async () => {
        if (fails) {
          throw new Error('Fixture list unavailable')
        }
        return { devices }
      }
      window.api.mobile.listRuntimeAccessGrants = async () => {
        if (fails) {
          throw new Error('Fixture list unavailable')
        }
        return { grants }
      }
      window.api.mobile.revokeDevice = async ({ deviceId }) => {
        devices = devices.filter((device) => device.deviceId !== deviceId)
        return { revoked: true }
      }
      window.api.mobile.revokeRuntimeAccess = async ({ deviceId }) => {
        grants = grants.filter((grant) => grant.deviceId !== deviceId)
        return { revoked: true }
      }
    },
    render: () => (
      <ConfirmationDialogProvider>
        <ExistingAccessSection />
      </ConfirmationDialogProvider>
    )
  })
}

export const oldDevicesAndLinks = sectionFixture({ oldDevices: 2, links: 2 })
export const oldDevicesOnly = sectionFixture({ oldDevices: 1 })
export const nothingLeft = sectionFixture({})
export const loadFailed = sectionFixture({ fails: true })
export const narrow = sectionFixture({ oldDevices: 2, links: 2, width: 276 })
