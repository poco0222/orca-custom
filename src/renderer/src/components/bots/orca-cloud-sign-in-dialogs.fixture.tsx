// Each setup dialog a bot asks for Orca sign-in in, signed out and once Sign in carried it on.
import { defineFixture } from '../../component-fixtures/component-fixture'
import { ConfirmationDialogProvider } from '../dismiss/confirmation/confirmation-dialog'
import {
  openGitHubInstall,
  resetGitHubInstallForTests,
  useGitHubInstallRecord
} from '@/lib/bot-github-install-record'
import { BotGitHubSetupDialog } from './github/BotGitHubSetupDialog'
import {
  click,
  cos,
  settle,
  signIn,
  signedOutStore,
  stubCloud
} from './orca-cloud-sign-in-host-fixture'

function GitHubSetup(): React.JSX.Element | null {
  const record = useGitHubInstallRecord()
  return record ? (
    <ConfirmationDialogProvider>
      <BotGitHubSetupDialog bot={cos} record={record} />
    </ConfirmationDialogProvider>
  ) : null
}
const openGitHub = (): void => {
  stubCloud()
  resetGitHubInstallForTests()
  openGitHubInstall(cos)
}
/** Add a connector › GitHub, signed out: the reason, Cancel, Sign in. */
export const gitHubSignedOut = defineFixture({
  width: 1000,
  store: signedOutStore(),
  setup: openGitHub,
  render: () => <GitHubSetup />
})
/** Sign in pressed: the browser is open and the dialog waits in place. */
export const gitHubWaiting = defineFixture({
  width: 1000,
  store: signedOutStore(true),
  setup: openGitHub,
  render: () => <GitHubSetup />,
  interact: () => click('Sign in').then(() => settle(300))
})
/** Signed in: the same dialog carries on. */
export const gitHubResumed = defineFixture({
  width: 1000,
  store: signedOutStore(),
  setup: openGitHub,
  render: () => <GitHubSetup />,
  interact: signIn
})
