import { defineFixture } from '../../component-fixtures/component-fixture'
import { withBotConnectorRuntime } from '@/lib/bot-connector-host-calls.test-fixture'
import { ConfirmationDialogProvider } from '../dismiss/confirmation/confirmation-dialog'
import { publishBots } from '@/lib/bot-catalog-snapshot'
import { cancelConnectorConnect } from '@/lib/connector-connect-state'
import type { Bot } from '../../../../shared/bot-types'
import type { ConnectorGitHubInstallation } from '../../../../shared/connector-bot-github-contract'
import {
  openGitHubInstall,
  resetGitHubInstallForTests,
  useGitHubInstallRecord
} from '@/lib/bot-github-install-record'
import { BotGitHubSetupDialog } from './github/BotGitHubSetupDialog'

const triage: Bot = {
  id: 'bot-triage',
  name: 'Triage bot',
  hostId: 'local',
  folder: 'triage',
  folderWorkspaceId: 'fw-triage',
  agent: 'claude',
  avatar: null,
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  linear: null,
  github: null,
  chatSessionId: null,
  createdAt: 1,
  updatedAt: 1
}

const scout: Bot = {
  ...triage,
  id: 'bot-scout',
  name: 'Scout',
  folder: 'scout',
  github: {}
}

const orcaBotTest: ConnectorGitHubInstallation = {
  installationId: '1',
  accountLogin: 'dana',
  repositories: [{ fullName: 'dana/orca-bot-test' }]
}

const notAnswered = async (): Promise<{ ok: false; error: string }> => ({
  ok: false,
  error: 'fixture'
})
// A browser trip that never comes back: the fixture shows the dialog, not the browser.
const neverReturns = (): Promise<never> => new Promise(() => {})

function stubConnectors(installations: ConnectorGitHubInstallation[], login = 'dana'): void {
  publishBots([triage, scout])
  Reflect.set(window.api, 'botGitHub', {
    state: async () => ({
      ok: true,
      value: {
        installUrl: 'https://github.com/apps/orca-ide/installations/new',
        account: { userId: '42', login },
        installations,
        defaultBotId: null
      }
    }),
    users: notAnswered,
    connect: neverReturns,
    cancelConnect: async () => undefined,
    unlink: neverReturns
  })
  // The page stays warm between fixtures: a trip an earlier one started must not show here.
  withBotConnectorRuntime(window.api)

  cancelConnectorConnect('local', 'github')
}

async function clickWhenShown(name: string): Promise<void> {
  for (let tries = 0; tries < 50; tries++) {
    const button = [...document.querySelectorAll('button')].find(
      (candidate) => candidate.textContent?.trim() === name
    )
    if (button) {
      button.click()
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

/** GitHub's setup dialog as Add connector opens it: from the saved setup record. */
function GitHubSetup({ bot }: { bot: Bot }): React.JSX.Element | null {
  const record = useGitHubInstallRecord()
  return record ? (
    <ConfirmationDialogProvider>
      <BotGitHubSetupDialog bot={bot} record={record} />
    </ConfirmationDialogProvider>
  ) : null
}
function openGitHubSetup(bot: Bot): void {
  resetGitHubInstallForTests()
  openGitHubInstall(bot)
}
const gitHubDialog = (): React.JSX.Element => <GitHubSetup bot={triage} />

export const gitHubOneInstall = defineFixture({
  width: 1100,
  setup: () => {
    stubConnectors([orcaBotTest])
    openGitHubSetup(triage)
  },
  render: gitHubDialog
})

export const gitHubTwoInstalls = defineFixture({
  width: 1100,
  setup: () => {
    stubConnectors([
      orcaBotTest,
      { installationId: '2', accountLogin: 'acme-org', repositories: null }
    ])
    openGitHubSetup(triage)
  },
  render: gitHubDialog
})

const longScout: Bot = {
  ...scout,
  name: 'Orchestration builder for the whole engineering team',
  folder: 'orchestration-builder'
}

// Scout is already on GitHub: setup ends on the done screen.
export const gitHubDone = defineFixture({
  width: 1100,
  setup: () => {
    stubConnectors([orcaBotTest])
    openGitHubSetup(scout)
  },
  render: () => <GitHubSetup bot={scout} />
})

// A long bot name, handle and login: the title ends in an ellipsis on one line, the full name on
// hover; in the try-it sample the ask gives way before the handle.
export const gitHubDoneLongName = defineFixture({
  width: 1100,
  setup: () => {
    stubConnectors([orcaBotTest], 'dana-lee-from-the-platform-infrastructure-team')
    openGitHubSetup(longScout)
  },
  render: () => <GitHubSetup bot={longScout} />
})

export const gitHubNotYou = defineFixture({
  width: 1100,
  setup: () => {
    stubConnectors([orcaBotTest])
    openGitHubSetup(triage)
  },
  render: gitHubDialog,
  interact: () => clickWhenShown('Not you?')
})
