import { defineFixture } from '../../../component-fixtures/component-fixture'
import { ConfirmationDialogProvider } from '../../dismiss/confirmation/confirmation-dialog'
import { RetiredCredentials } from './RetiredCredentials'

function credentialsFixture({
  minimaxFails = false,
  confirming = false,
  width = 720
}: {
  minimaxFails?: boolean
  confirming?: boolean
  width?: number
}): ReturnType<typeof defineFixture> {
  return defineFixture({
    width,
    setup: () => {
      const saved = { key: true, cookie: true, zcode: true, opencode: true }
      const minimax = async () => {
        if (minimaxFails) {
          throw new Error('Fixture status unavailable')
        }
        return {
          configured: saved.key || saved.cookie,
          apiKeyConfigured: saved.key,
          cookieConfigured: saved.cookie,
          apiKeyProtection: null,
          cookieProtection: null
        }
      }
      const zcode = async () => ({
        apiKeyConfigured: saved.zcode,
        zcodeCliConfigured: false,
        apiKeyProtection: null
      })
      const opencode = async () => ({
        apiKeyConfigured: saved.opencode,
        // Settings hold no cookie here, as when a sealed one can't be opened.
        sessionCookieConfigured: true
      })
      window.api.minimaxCredentials.getStatus = minimax
      window.api.minimaxCredentials.clearApiKey = () => {
        saved.key = false
        return minimax()
      }
      window.api.minimaxCredentials.clearCookie = () => {
        saved.cookie = false
        return minimax()
      }
      window.api.zcodePlanCredentials.getStatus = zcode
      window.api.zcodePlanCredentials.clearApiKey = () => {
        saved.zcode = false
        return zcode()
      }
      window.api.opencodeGoCredentials.getStatus = opencode
      window.api.opencodeGoCredentials.clearApiKey = () => {
        saved.opencode = false
        return opencode()
      }
    },
    render: () => (
      <ConfirmationDialogProvider>
        <RetiredCredentials />
      </ConfirmationDialogProvider>
    ),
    interact: confirming
      ? async (frame) => {
          await new Promise((resolve) => setTimeout(resolve, 500))
          const clear = frame.querySelector<HTMLButtonElement>('li button')
          if (!clear) {
            throw new Error('No saved key to clear')
          }
          clear.click()
          await new Promise((resolve) => setTimeout(resolve, 500))
        }
      : undefined
  })
}

export const saved = credentialsFixture({})
export const partlyUnreadable = credentialsFixture({ minimaxFails: true })
export const confirming = credentialsFixture({ confirming: true })
export const narrow = credentialsFixture({ minimaxFails: true, width: 380 })
