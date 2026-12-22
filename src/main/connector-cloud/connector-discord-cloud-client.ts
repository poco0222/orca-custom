import type { BotSlackResult } from '../../shared/connector-bot-slack-contract'
import type {
  ConnectorDiscordDisconnectResponse,
  ConnectorDiscordGuildsResponse,
  ConnectorDiscordInstallResponse,
  ConnectorDiscordJoinGuildResponse,
  ConnectorDiscordPeopleResponse,
  ConnectorDiscordState
} from '../../shared/connector-bot-discord-contract'

export async function unsupported<T>(..._args: unknown[]): Promise<BotSlackResult<T>> {
  return { ok: false, error: 'unsupported' }
}

export function discordCloudClient() {
  return {
    discordState: unsupported<ConnectorDiscordState>,
    startDiscordInstall: unsupported<ConnectorDiscordInstallResponse>,
    discordGuilds: unsupported<ConnectorDiscordGuildsResponse>,
    joinDiscordGuild: unsupported<ConnectorDiscordJoinGuildResponse>,
    discordPeople: unsupported<ConnectorDiscordPeopleResponse>,
    setDiscordDefaultBot: unsupported<undefined>,
    disconnectDiscordGuild: unsupported<ConnectorDiscordDisconnectResponse>,
    unlinkDiscord: unsupported<undefined>
  }
}
