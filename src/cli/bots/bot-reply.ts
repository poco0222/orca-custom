import { randomUUID } from 'node:crypto'
import { readCallerPaneKey } from '../../shared/agent-hook-listener/transport/agent-hook-scrub-safe-env'
import { readInjectedAgentSessionId } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { CONNECTOR_REPLY_UNAVAILABLE } from '../../shared/rpc-contract/connectors/connector-params'
import type { CommandHandler } from '../dispatch/dispatch'
import { readTextOrFileFlag } from '../arguments/command-body-input'
import { getOptionalStringFlag } from '../arguments/flags'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { readReplyNotes } from './bot-reply-notes'
import { formatReply, type ConnectorReply, type BotReplyResult } from './bot-reply-format'

// The host retries an unavailable cloud itself, waiting out Retry-After, so the call can take a while.
const REPLY_TIMEOUT_MS = 180_000

// A host that can't post for anyone: connectors off or signed out.
const REPLY_UNAVAILABLE_CODES = new Set(['connector_not_connected', 'connectors_disabled'])

// Each says what was true and what to do instead; a Home chat or automation run is the common case.
const REPLY_REFUSALS: Readonly<Record<string, string>> = {
  not_a_cloud_conversation:
    "Nothing was posted: this chat isn't attached to a GitHub thread on this host. A reply works only in a conversation someone started by messaging the bot there, or an event's run that answers in its thread. Your Home chat has none, and an automation run has one only when its results go to the event's thread (--results-to thread); put it in your final message, which goes wherever this chat's results go.",
  bot_chat_reply:
    'Nothing was posted: this is your Chat, which has no one conversation to post into. Your final message is posted when you finish.',
  not_this_bots_conversation:
    "Nothing was posted: this chat's conversation doesn't belong to this bot."
}

type ReplyCaller = { paneKey: string } | { sessionId: string }

function replyCaller(): ReplyCaller {
  const paneKey = readCallerPaneKey(process.env)
  // A native chat's agent has no pane; its session id names the chat.
  const sessionId = readInjectedAgentSessionId()
  if (paneKey) {
    return { paneKey }
  }
  if (sessionId) {
    return { sessionId }
  }
  throw new RuntimeClientError(
    'invalid_argument',
    'Run this from an agent a GitHub message woke; this is not an Orca agent pane or chat.'
  )
}

function refusalOf(error: unknown): never {
  if (error instanceof RuntimeClientError && REPLY_UNAVAILABLE_CODES.has(error.code)) {
    throw new RuntimeClientError('not_a_cloud_conversation', CONNECTOR_REPLY_UNAVAILABLE)
  }
  const refusal = error instanceof RuntimeClientError && REPLY_REFUSALS[error.code]
  if (refusal) {
    throw new RuntimeClientError(error.code, refusal)
  }
  throw error
}

export const BOT_REPLY_HANDLERS: Record<string, CommandHandler> = {
  'bot reply': async ({ flags, client, json, cwd }) => {
    const caller = replyCaller()
    const notes = readReplyNotes(flags)
    const emoji = getOptionalStringFlag(flags, 'react')
    const sessionId = readInjectedAgentSessionId()
    if (emoji && !sessionId) {
      throw new RuntimeClientError('invalid_argument', "--react works only in a bot's chat.")
    }
    const text = await readTextOrFileFlag(flags, cwd, 'text', false)
    if (text !== undefined && !text.trim()) {
      throw new RuntimeClientError('invalid_argument', 'The text is empty.')
    }
    if (!text && (notes || !emoji)) {
      throw new RuntimeClientError(
        'invalid_argument',
        notes ? 'Line notes need --text, the review they go with.' : 'Give --text or --react.'
      )
    }
    const reacted =
      emoji && sessionId
        ? await client
            .call<{ ok: true }>(
              'connector.react',
              { sessionId, emoji },
              { timeoutMs: REPLY_TIMEOUT_MS }
            )
            .catch(refusalOf)
        : undefined
    const replied = text
      ? await client
          .call<ConnectorReply>(
            'connector.reply',
            { ...caller, replyId: randomUUID(), text, ...(notes ? { review: notes } : {}) },
            { timeoutMs: REPLY_TIMEOUT_MS }
          )
          .catch(refusalOf)
      : undefined
    const envelope = replied ?? reacted
    if (!envelope) {
      return
    }
    const result: BotReplyResult = {
      ...(reacted && emoji ? { reacted: emoji } : {}),
      ...(replied ? { reply: replied.result } : {})
    }
    printResult({ ...envelope, result }, json, (value) =>
      [
        ...(value.reacted ? [`Reacted ${value.reacted}.`] : []),
        ...(value.reply ? [formatReply(value.reply)] : [])
      ].join('\n')
    )
  }
}
