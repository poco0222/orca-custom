import { defineFixture } from '../../component-fixtures/component-fixture'
import { openBotConnectorPage } from './bot-connector-page'
import {
  base,
  clickWhenShown,
  empty,
  named,
  Panel,
  settle,
  stub,
  switchedToCodex
} from './bot-connectors-host-fixture'

export const list = defineFixture({
  width: 372,
  setup: () => stub(),
  render: () => <Panel bot={base} />
})

/** The side panel at its narrowest: every row's logo is one 20 px bare mark, in line with the header. */
export const listNarrow = defineFixture({
  width: 300,
  setup: () => stub(),
  render: () => <Panel bot={base} />
})

/** Seeded Datadog MCP tool row alongside the connector list. */
export const datadogToolRow = defineFixture({
  width: 372,
  setup: () =>
    stub({
      owned: [{ name: 'datadog', detail: 'https://mcp.datadoghq.com/v1/mcp', remote: true }]
    }),
  render: () => <Panel bot={base} />
})

export const none = defineFixture({
  width: 372,
  setup: () => stub(),
  render: () => <Panel bot={empty} />
})

export const addDialog = defineFixture({
  width: 900,
  setup: () => stub(),
  render: () => <Panel bot={base} />,
  interact: () => clickWhenShown(named('Add'))
})

/** Vercel and an app added by URL, signed in, among the other connectors. */
export const appsSignedIn = defineFixture({
  width: 372,
  setup: () => stub({ tools: true }),
  render: () => <Panel bot={base} />
})

/** Switched to Codex after signing in on Claude Code: Vercel needs sign-in again, so it opens. */
export const appsNeedSignInAfterAgentSwitch = defineFixture({
  width: 372,
  setup: () => stub({ tools: true }),
  render: () => <Panel bot={switchedToCodex} />
})

/** All apps keeps Vercel listed once added, with Manage in place of Add. */
export const addDialogAppAdded = defineFixture({
  width: 900,
  setup: () => stub({ tools: true }),
  render: () => <Panel bot={base} />,
  interact: async () => {
    await clickWhenShown(named('Add'))
    await settle(300)
  }
})

/** A category keeps its added apps too. */
export const addDialogCategoryAppAdded = defineFixture({
  width: 900,
  setup: () => stub({ tools: true }),
  render: () => <Panel bot={base} />,
  interact: async () => {
    await clickWhenShown(named('Add'))
    await clickWhenShown((button) => button.textContent?.trim().startsWith('Coding') === true)
    await settle(300)
  }
})

/** Two GitHub orgs: each title names its own. */
export const sameServiceRows = defineFixture({
  width: 372,
  setup: () => stub({ sameService: true }),
  render: () => <Panel bot={base} />
})

/** The same rows narrower: the service gives way before the name. */
export const sameServiceRowsNarrow = defineFixture({
  width: 260,
  setup: () => stub({ sameService: true }),
  render: () => <Panel bot={base} />
})

// Opens a row as a click would, without the focus ring a scripted click leaves on Back.
const openRow = async (name: string): Promise<void> => {
  // After the connectors are read, so the row is the loaded one.
  await settle(500)
  await clickWhenShown(named(name))
  await settle(250)
  const focused = document.activeElement
  if (focused instanceof HTMLElement) {
    focused.blur()
  }
}

const fresh = (options?: Parameters<typeof stub>[0]): void => {
  stub(options)
  // The page stays warm between fixtures; each starts on the list.
  openBotConnectorPage(null)
}

/** gh signed out on the computer the bot runs on: the GitHub row's status line. */
export const ghSignedOutList = defineFixture({
  width: 372,
  setup: () => fresh({ ghSignedOut: true }),
  render: () => <Panel bot={base} />
})

/** gh signed out: one line under the GitHub page's header. */
export const ghSignedOutGitHubPage = defineFixture({
  width: 420,
  setup: () => fresh({ ghSignedOut: true }),
  render: () => <Panel bot={base} />,
  interact: () => openRow('GitHub · stablyai')
})

/** The longest name, in the narrowest pane: the heading wraps. */
export const longNamePageNarrow = defineFixture({
  width: 300,
  setup: () => fresh({ sameService: true }),
  render: () => <Panel bot={base} />,
  interact: () => openRow('GitHub · Alice-H')
})

const openPageMenu = async (row: string, name: string): Promise<void> => {
  await openRow(row)
  const trigger = [...document.querySelectorAll<HTMLElement>('button')].find(
    (button) => button.getAttribute('aria-label') === `${name} actions`
  )
  trigger?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
  await settle(200)
}

/** The GitHub page's menu: add an org, another login, or read again what the logins reach. */
export const gitHubPageMenu = defineFixture({
  width: 420,
  setup: () => fresh(),
  render: () => <Panel bot={base} />,
  interact: () => openPageMenu('GitHub · stablyai', 'GitHub · stablyai')
})
