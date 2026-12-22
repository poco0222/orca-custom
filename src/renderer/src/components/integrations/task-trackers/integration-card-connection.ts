import type { ProviderHostScope } from '../../provider-accounts/provider-account-scope'
import type { SettingsHostScope } from '../../settings/host-scope/settings-host-scope'
import type { HostSettingsReply } from '../../settings/host-scope/use-host-setting'
import {
  hostAcceptsIntegrationWrite,
  type HostOwnedIntegration
} from '../../../../../shared/settings/host-owned-integrations'

// Stands in for the picked host while the default host owns the card: nothing is read for it.
export const NO_PICKED_HOST: SettingsHostScope = { target: { kind: 'local' }, available: false }

// Stable selectors let cards share the same settings read.
const READ_INTEGRATION_WRITES: Record<
  HostOwnedIntegration,
  (settings: HostSettingsReply) => boolean
> = {
  linear: (settings) => hostAcceptsIntegrationWrite(settings, 'linear'),
  jira: (settings) => hostAcceptsIntegrationWrite(settings, 'jira'),
  bitbucket: (settings) => hostAcceptsIntegrationWrite(settings, 'bitbucket')
}
const NO_WRITE_GATE = (): boolean => true

export function integrationWriteCapability(integration?: HostOwnedIntegration) {
  return integration ? READ_INTEGRATION_WRITES[integration] : NO_WRITE_GATE
}

/** What an integration card shows and changes, whichever host owns it. */
export type IntegrationCardConnection<
  Status,
  TestId = string,
  DisconnectId = string,
  DialogHost = undefined
> = {
  /** Changes with the owning host; the open dialog and test results belong to one host. */
  hostKey: string
  remote: boolean
  status: Status
  checking: boolean
  connected: boolean
  scope: ProviderHostScope
  followsHostPicker: boolean
  /** The owning host gave no answer; shown with a retry in place of the account. */
  unreachableNote: string | null
  /** Why access cannot be added or removed here; the account is still shown. */
  writeBlockedNote: string | null
  recheck: () => void
  /** A re-check is already out. */
  rechecking?: boolean
  test: (id: TestId) => Promise<{ ok: boolean; error?: string }>
  disconnect: (id: DisconnectId) => Promise<void>
  /** Set when credentials go to an explicitly picked host rather than the default one. */
  dialogHost?: DialogHost
}
