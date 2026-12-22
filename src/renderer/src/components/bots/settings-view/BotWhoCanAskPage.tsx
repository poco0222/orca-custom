// Who can ask the bot: each GitHub org's own whole list.
import type { Bot } from '../../../../../shared/bot-types'
import { BotNoConnectors } from '../../settings/bots/BotConnectorsSection'
import { type BotConnectorEntry, useBotConnectorEntries } from '../bot-connector-entries'
import { botConnectorTitleText } from '../bot-connector-titles'
import { BotWhoCanAskList } from '../BotWhoCanAskList'
import { useGitHubCard } from '../github/BotGitHubCard'
import { GitHubIcon } from '../../icons/GitHubIcon'

type GitHubEntry = Extract<BotConnectorEntry, { kind: 'github' }>

function GitHubPeople({ bot, entry }: { bot: Bot; entry: GitHubEntry }): React.JSX.Element {
  const { people } = useGitHubCard(bot, entry.installation)
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h3 className="flex items-center gap-2 px-1 text-xs font-medium text-muted-foreground">
        <GitHubIcon className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate">{botConnectorTitleText(entry.title)}</span>
      </h3>
      <div className="rounded-[10px] bg-foreground/[0.035] p-3">
        <BotWhoCanAskList bot={bot} service={people} />
      </div>
    </section>
  )
}

export function BotWhoCanAskPage({ bot }: { bot: Bot }): React.JSX.Element {
  const entries = useBotConnectorEntries(bot).filter((entry) => entry.kind === 'github')
  if (entries.length === 0) {
    return <BotNoConnectors bot={bot} />
  }
  return (
    <>
      {entries.map((entry) => (
        <GitHubPeople key={entry.key} bot={bot} entry={entry} />
      ))}
    </>
  )
}
