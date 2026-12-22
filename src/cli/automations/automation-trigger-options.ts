// `orca automations trigger-options`: each source's events and the filters an --on rule takes.
import { GITHUB2_EVENT_KINDS } from '../../shared/automation-github-triggers'
import {
  AUTOMATION_EVENT_KINDS,
  type AutomationEventSource
} from '../../shared/automation-event-triggers'
import {
  botEventSources,
  signedOutTriggerOptionsNote,
  type BotConnectors
} from '../../shared/bot-event-sources'
import { CONNECTOR_SOURCE_NAMES } from '../../shared/connectors/external-conversation-link'
import { RuntimeClientError } from '../runtime/connection/types'
import * as own from './automation-own-trigger-spec'
import { offeredEvents } from './automation-offered-events'
import { RUN_TRIGGER_OPTION } from './automation-workflow-run-spec'
import {
  EVENT_WORDS,
  PLACE_WORDS,
  SOURCE_NOTES,
  SUBJECT_WORDS,
  WORKFLOW_WAIT_RECIPE
} from './automation-event-words'
import { WEBHOOK_TRIGGER_OPTIONS } from '../webhooks/webhook-trigger-spec'

// Offered only for a bot whose host's Orca Cloud takes webhooks.
type ActiveSource = 'github' | 'webhook'
const ALL_SOURCES: readonly ActiveSource[] = ['github', 'webhook']

function isKnownSource(raw: string): raw is AutomationEventSource {
  return ALL_SOURCES.some((source) => source === raw)
}

export function offeredEventSources(
  only?: AutomationEventSource,
  bot?: BotConnectors
): readonly ActiveSource[] {
  const offered = ALL_SOURCES.filter((source) => source !== 'webhook' || bot?.webhooks === true)
  return only ? offered.filter((source) => source === only) : offered
}

/** Each source's events and filters, for `orca automations trigger-options`; with a bot, only its connectors' in full. */
export function formatAutomationTriggerOptions(
  only?: AutomationEventSource,
  bot?: BotConnectors
): string {
  const heard = bot ? botEventSources(bot) : undefined
  const sources = offeredEventSources(only, bot).map((source) => {
    if (source === 'webhook') {
      return WEBHOOK_TRIGGER_OPTIONS
    }
    const words: Record<string, string> = EVENT_WORDS[source]
    if (bot && !heard?.includes(source)) {
      const name = CONNECTOR_SOURCE_NAMES[source]
      return `${source}: none of these start ${bot.name}, which has no ${name} connector (\`orca bot connectors --offer ${source}\` shows its owner a Connect card): ${AUTOMATION_EVENT_KINDS[source].map((event) => `${source}.${event}`).join(', ')}`
    }
    // GitHub's newer events and label=, and finished workflow runs, only where this bot's Orca Cloud
    // sends them.
    const older = bot !== undefined && bot.githubEvents2 !== true
    const workflows = bot === undefined || bot.githubWorkflows === true
    return [
      `${source}:`,
      ...offeredEvents(source, bot).map((event) => `  ${source}.${event}  when ${words[event]}`),
      `  in=<places>  only in these ${PLACE_WORDS[source]}, comma-separated`,
      `  subject=<one>  only ${SUBJECT_WORDS[source]}`,
      '  contains="<text>"  only when the text contains this (any case)',
      '  from=<people>  only these people: @name or their id, comma-separated; anyone by default',
      '  except=<people>  never these people (a shared service account, say): @name or their id, comma-separated; with from=, those from= names but these',
      own.OWN_TRIGGER_OPTION,
      ...(older ? [] : ['  label=<name>  github.labeled only: only this label (any case)']),
      ...(workflows ? [RUN_TRIGGER_OPTION] : []),
      ...(SOURCE_NOTES[source] ? [`  ${SOURCE_NOTES[source]}`] : []),
      ...(workflows ? [`  ${WORKFLOW_WAIT_RECIPE}`] : []),
      ...(older
        ? [
            `  ${bot?.name ?? 'This bot'}'s Orca Cloud doesn't send ${GITHUB2_EVENT_KINDS.map((event) => `github.${event}`).join(', ')} or label= yet: to follow a pull request, wait on github.ci_failed, pr_merged, review, review_comment and comment until it updates.`
          ]
        : [])
    ].join('\n')
  })
  // A bot reads "you" as itself.
  return [
    '"You" below is the bot\'s owner.',
    ...(bot?.cloudSignedOut ? [signedOutTriggerOptionsNote(bot)] : []),
    ...sources,
    'Besides these, only a time starts one: `--trigger` for a schedule, or `--once --by <ISO time>` alone for a one-time reminder ("in 10 minutes"). For an event that isn\'t listed, tell your owner instead of polling for it on a schedule. This list grows as connectors and Orca update: run this again before saying an event can\'t start one.',
    "A run gets your prompt, then the event: its source, kind and time; then, quoted, who did it, where, a link and the text. With --results-to thread (the default when only these events start it), the run answers in the event's thread: `orca bot reply` posts there, and so does its final message. `orca skills get orca-cli --reference automations` has each source's fields."
  ].join('\n\n')
}

export function parseAutomationEventSource(
  raw: string | undefined
): AutomationEventSource | undefined {
  if (raw === undefined) {
    return undefined
  }
  if (!isKnownSource(raw)) {
    throw new RuntimeClientError(
      'invalid_argument',
      `--source must be one of ${ALL_SOURCES.join(', ')}`
    )
  }
  return raw
}
