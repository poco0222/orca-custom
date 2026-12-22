// The connector and what moves with it, on any host: the desktop app, Electron `orca serve` and orcad.
import { BotAvatarSync } from './bot-avatar-sync'
import { withBotsCloudClient } from './bots-cloud-client'
import { createConnectorCloud } from './connector-cloud-install'
import { ConnectorGitHubInstallations } from './connector-github-installations'
import type { ConnectorRuntimeKind } from './connector-machine'
import { connectorAccount } from './connector-token-mint'
import { notifyBotCouldNotFinish, runtimeBotOwnerNotice } from '../bots/bot-could-not-finish'
import { WebhookHostService } from '../webhooks/webhook-host-service'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { Store } from '../persistence/loading-store/store'
import { withGitHubMembersTagged } from '../../shared/bot-types'
import { splitBotsByOlderBuildSupport } from '../../shared/bots/bot-older-build-support'
import { ORCA_CLOUD_TEAM_POLICY_FLAGS } from '../../shared/orca-profiles/orca-cloud-team-policy'
import { onTeamFeatureBlockChanged } from '../orca-profiles/cloud-auth/active-team-capabilities'

export type ConnectorHostOptions = {
  runtime: OrcaRuntimeService
  store: Store
  /** This host's own data folder, so the connector mints as its own account and install id. */
  userDataPath: string
  /** From the caller: a server never says it is a desktop. */
  kind: ConnectorRuntimeKind
  /** Quitting or relaunching: nothing new starts. */
  isFenced: () => boolean
}

export type ConnectorHost = {
  gitHubInstallations: ConnectorGitHubInstallations
  /** Stops the host work's timers, for a host that stops without exiting. */
  stop: () => void
}

/**
 * Sets the runtime's connector before any account hook can fire. Install even while signed out:
 * the connector is null only without Orca Cloud auth config, so a later sign-in needs no reinstall.
 */
export function installConnectorHost({
  runtime,
  store,
  userDataPath,
  kind,
  isFenced
}: ConnectorHostOptions): ConnectorHost {
  const account = () => connectorAccount(userDataPath)
  const gitHubInstallations = new ConnectorGitHubInstallations({
    account,
    fetchState: () =>
      withBotsCloudClient(runtime.getConnectorCloud(), (client) => client.githubState())
  })
  const warnDropped = (error: unknown) =>
    console.warn('[webhooks] could not drop a deleted hook from its automation', error)
  const botFolder = (botId: string): string | null => {
    const bot = store.getBots().find((entry) => entry.id === botId)
    const folder = store.getFolderWorkspaces().find((entry) => entry.id === bot?.folderWorkspaceId)
    // Bot homes live under this host's ~/.orca/bots; a remote path is never written as a local one.
    return folder && !folder.connectionId ? folder.folderPath : null
  }
  const webhooks = new WebhookHostService({
    userDataPath,
    account,
    cloud: () => runtime.getConnectorCloud(),
    automations: {
      list: () => store.listAutomations(),
      runs: (automationId) => store.listAutomationRuns(automationId),
      setTriggers: (id, on) => {
        runtime.updateAutomation(id, { on }).catch(warnDropped)
      },
      remove: (id) => {
        runtime.deleteAutomation(id).catch(warnDropped)
      }
    },
    botFolder,
    botFolders: () =>
      store.getBots().flatMap((bot) => {
        const folder = botFolder(bot.id)
        return folder ? [folder] : []
      }),
    botExists: (botId) => store.getBots().some((entry) => entry.id === botId),
    newerAgentBotIds: () =>
      new Set(splitBotsByOlderBuildSupport(store.getBots()).newer.map((bot) => bot.id)),
    bot: (botId) => store.getBots().find((entry) => entry.id === botId),
    notifyOwner: (bot, automation, notice) =>
      notifyBotCouldNotFinish(runtimeBotOwnerNotice(runtime), bot, automation, notice),
    runForEvent: (automationId, event, gate) =>
      runtime.runAutomationForEvent(automationId, event, gate)
  })
  const avatars = new BotAvatarSync({
    bots: {
      enabled: () => runtime.bots.enabled(),
      list: () => runtime.bots.list(),
      readAvatarImage: (...args) => runtime.bots.readAvatarImage(...args)
    },
    cloud: () => runtime.getConnectorCloud()
  })
  runtime.setConnectorCloud(
    createConnectorCloud({
      runtime,
      store,
      userDataPath,
      kind,
      isFenced,
      gitHubInstallations,
      webhooks,
      onHelloAnswered: () => avatars.changed()
    })
  )
  const stops: (() => void)[] = []
  // Only a host with Orca Cloud makes webhooks, as it alone hosts the connector.
  const connector = runtime.getConnectorCloud()
  if (connector) {
    runtime.setWebhooks(webhooks)
    stops.push(
      () => webhooks.stop(),
      onTeamFeatureBlockChanged(ORCA_CLOUD_TEAM_POLICY_FLAGS.bots, () => {
        connector.helloInputsChanged()
        runtime.notifyBotsChanged({ kinds: ['settings', 'bot'] })
      })
    )
    runtime.onClientEvent(
      (event) => {
        if (event.type === 'automationsChanged' || event.type === 'reposChanged') {
          webhooks.changed()
        }
      },
      { consumesTerminalSideEffects: false }
    )
    runtime.onBotsWritten(() => webhooks.botsWritten())
    void webhooks.start()
  }
  // Once the account's orgs are known, people saved before orgs had rows go in each of them.
  gitHubInstallations.onChange(() => {
    const ids = gitHubInstallations.ids()
    for (const bot of store.getBots()) {
      if (withGitHubMembersTagged(bot, ids) !== bot) {
        runtime.bots
          .update(bot.id, (saved) => ({ members: withGitHubMembersTagged(saved, ids).members }))
          .catch((error: unknown) => console.warn('[bots] could not tag GitHub people', error))
      }
    }
  })
  runtime.onBotsWritten(() => avatars.changed())
  // Turning bots on or off runs a pass of the pictures.
  stops.push(
    store.onSettingsChanged((updates) => {
      if (updates.botsEnabled !== undefined) {
        avatars.changed()
        runtime.notifyBotsChanged({ kinds: ['settings'] })
      }
    })
  )
  // A team turning bots on or off, Orca Cloud answering again, or a sign-in: each is a real step for the
  // pictures, so one that failed to send goes then.
  stops.push(onTeamFeatureBlockChanged(ORCA_CLOUD_TEAM_POLICY_FLAGS.bots, () => avatars.changed()))
  if (connector) {
    stops.push(connector.onBack((why) => avatars.retryOwed(why)))
  }
  avatars.changed()
  runtime.connectorGitHubInstallations = gitHubInstallations
  return {
    gitHubInstallations,
    stop: () => stops.splice(0).forEach((stop) => stop())
  }
}
