// GitHub's bot picker displays the mascot id or uploaded picture linked to the signed-in account.
import { parseBotAvatar } from '../../shared/bot-avatar'
import { type BotLookupIndex, createBotLookupIndex } from '../../shared/bots/bot-lookup-index'
import type { Bot } from '../../shared/bot-types'
import type { ConnectorBotAvatarRequest } from '../../shared/connector-bot-slack-contract'
import type { BotController } from '../bots/bot-controller'
import { BotAvatarOwed } from './bot-avatar-owed'
import { connectorStopNeedsSignIn, SIGNED_OUT } from './connector-cloud-request'
import { BotAvatarSent } from './bot-avatar-sent'
import type { ConnectorBack } from './connector-reach'
import { botsCloudClient } from './bots-cloud-client'
import type { ConnectorCloud } from './connector-cloud'

type SyncedBot = Pick<Bot, 'id' | 'folderWorkspaceId' | 'avatar' | 'github'>

// A failed send tries again after this, unless a bot write retries it first.
const RETRY_MS = 60_000
// A picture the cloud refused for a bot it doesn't know (yet: the hello registering it may still be
// on its way) waits this long, doubling per refusal up to the cap, unless a bot write comes first.
const MAX_REFUSED_WAIT_MS = 30 * 60_000
// Sends in flight at once, so a large roster never fans out into one request per bot.
const MAX_CONCURRENT_SENDS = 4

export class BotAvatarSync {
  private readonly sent = new BotAvatarSent(() => this.deps.cloud()?.knownAccount())
  // One send per bot at a time, so an older picture never lands after a newer one; the picture in flight.
  private readonly sending = new Map<string, string>()
  // Per bot, the avatar the cloud refused as an unknown bot, and until when it waits.
  private readonly refused = new Map<string, { avatar: string; waitMs: number; until: number }>()
  // Bots waiting for a send slot, each as last seen.
  private readonly queued = new Map<string, SyncedBot>()
  // Bots a pass met mid-send: their picture may have changed since.
  private readonly changedWhileSending = new Set<string>()
  // Real steps so far (bot writes, a sign-in), so a failure or refusal that crossed one goes again.
  private writes = 0
  // Poll outages ended so far, so a failure (never a refusal) that crossed one goes again.
  private recoveries = 0
  private readonly owed = new BotAvatarOwed()
  private retry: ReturnType<typeof setTimeout> | null = null
  private readonly lookup: BotLookupIndex<SyncedBot>

  constructor(
    private readonly deps: {
      bots: Pick<BotController, 'enabled' | 'readAvatarImage'> & {
        list: () => SyncedBot[]
      }
      cloud: () => (Pick<ConnectorCloud, 'call'> & Pick<ConnectorCloud, 'knownAccount'>) | null
    }
  ) {
    this.lookup = createBotLookupIndex(() => this.deps.bots.list())
  }

  /** After any bot write, and once at start for changes made while signed out or offline. */
  changed(): void {
    // A write may be what registers a refused bot with the cloud: everything is tried again.
    this.writes++
    this.refused.clear()
    this.owed.clear()
    this.pass()
  }

  /** Pending pictures go again; a fresh step (a sign-in, an outage ending) also renews sends on their way. */
  retryOwed(why: ConnectorBack): void {
    this.writes += why === 'signedIn' ? 1 : 0
    this.recoveries += why === 'recovered' ? 1 : 0
    for (const botId of this.owed.take(why)) {
      this.sent.delete(botId)
      if (!this.sending.has(botId)) {
        this.resend(botId)
      }
    }
    // Another account may have signed in: its connector gets each picture it hasn't taken.
    if (why === 'signedIn') {
      this.pass()
    }
  }

  private resend(botId: string): void {
    // With bots off it waits, unsent, for the next pass (the next bot write) instead of a timer.
    if (!this.deps.bots.enabled()) {
      return
    }
    const bot = this.lookup.byId(botId)
    if (bot?.github && bot.avatar) {
      this.queued.set(bot.id, bot)
      this.pump()
    }
  }

  private pass(fromTimer = false): void {
    if (!this.deps.bots.enabled()) {
      this.queued.clear()
      return
    }
    let waiting = false
    const present = new Set<string>()
    // Signed out, nothing goes again: nothing would be taken, and the next sign-in passes again.
    const account = this.sent.account()
    for (const bot of this.deps.bots.list()) {
      // Unlinking drops the sent record so reconnecting publishes the current avatar again.
      if (!bot.github) {
        continue
      }
      present.add(bot.id)
      if (!bot.avatar || (fromTimer && this.owed.has(bot.id))) {
        this.queued.delete(bot.id)
        continue
      }
      const flying = this.sending.get(bot.id)
      if (flying !== undefined) {
        // Only a picture other than the one in flight needs a look once it lands.
        if (flying !== bot.avatar) {
          this.changedWhileSending.add(bot.id)
        }
        continue
      }
      if (this.sent.took(bot.id, bot.avatar, account)) {
        this.queued.delete(bot.id)
        continue
      }
      const refused = this.refused.get(bot.id)
      if (refused?.avatar === bot.avatar && Date.now() < refused.until) {
        waiting = true
        continue
      }
      this.queued.set(bot.id, bot)
    }
    // A bot deleted while it waited for a slot is not sent.
    for (const id of this.queued.keys()) {
      if (!present.has(id)) {
        this.queued.delete(id)
      }
    }
    // A deleted bot keeps nothing here. Only a bot write deletes one, so the retry timer's passes skip this.
    if (!fromTimer) {
      for (const kept of [this.owed, this.sent, this.refused]) {
        for (const id of kept.keys()) {
          if (!present.has(id)) {
            kept.delete(id)
          }
        }
      }
    }
    if (waiting) {
      this.retryLater()
    }
    this.pump()
  }

  private pump(): void {
    if (!this.deps.bots.enabled()) {
      // Turning bots on (the setting or the team) runs a pass that queues them again.
      this.queued.clear()
      return
    }
    for (const [id, bot] of this.queued) {
      if (this.sending.size >= MAX_CONCURRENT_SENDS) {
        return
      }
      this.queued.delete(id)
      if (bot.avatar && !this.sending.has(id)) {
        void this.send(bot, bot.avatar)
      }
    }
  }

  private retryLater(): void {
    this.retry ??= setTimeout(() => {
      this.retry = null
      this.pass(true)
    }, RETRY_MS)
    this.retry.unref?.()
  }

  private async send(bot: SyncedBot, avatar: string): Promise<void> {
    const parsed = parseBotAvatar(bot.avatar)
    // The cloud accepts mascot ids and uploaded images.
    if (parsed?.kind !== 'mascot' && parsed?.kind !== 'upload') {
      return
    }
    const cloud = this.deps.cloud()
    // Signed out, nothing can be taken and nothing waits on a timer: the next sign-in's pass sends it.
    if (!cloud || this.sent.account() === null) {
      return
    }
    this.sending.set(bot.id, avatar)
    const writes = this.writes
    const recoveries = this.recoveries
    let sent = false
    let refused = false
    let sentAs: string | null = null
    let signInNeeded = false
    try {
      const png = parsed.kind === 'upload' ? await this.deps.bots.readAvatarImage(bot.id) : null
      const body: ConnectorBotAvatarRequest | null =
        parsed.kind === 'mascot'
          ? { v: 1, kind: 'mascot', id: parsed.id }
          : png && { v: 1, kind: 'upload', version: parsed.version, png: png.toString('base64') }
      sentAs = this.sent.account()
      const result = body && sentAs ? await botsCloudClient(cloud).setAvatar(bot.id, body) : null
      sent = result?.ok === true
      refused = result?.ok === false && result.error === 'unknown_bot'
      signInNeeded =
        result?.ok === false &&
        (result.error === SIGNED_OUT.error || connectorStopNeedsSignIn(result.error))
    } catch (error) {
      console.error('Failed to send the bot’s picture to the cloud:', error)
    }
    this.sending.delete(bot.id)
    const stepped = writes !== this.writes
    if (sent) {
      this.owed.delete(bot.id)
      this.sent.set(bot.id, sentAs, avatar)
      // Another account signed in while it was out: its sign-in pass skipped this bot, so it goes again.
      if (this.sent.anotherThan(sentAs)) {
        this.resend(bot.id)
      }
      // The picture may have changed while this one was on its way: only then is the roster read again.
      // While bots are off, turning them on reads it again.
      if (this.changedWhileSending.delete(bot.id) && this.deps.bots.enabled()) {
        this.pass(true)
      }
    } else if (refused && stepped) {
      // A bot write meanwhile may have registered it, or changed its picture: that write's own pass skipped
      // this bot while it was in flight, so only this bot goes again.
      this.resend(bot.id)
    } else if (refused) {
      // The cloud doesn't know this bot: it is asked again less and less often, or after a write.
      const before = this.refused.get(bot.id)
      const waitMs = Math.min(
        before?.avatar === avatar ? before.waitMs * 2 : RETRY_MS,
        MAX_REFUSED_WAIT_MS
      )
      this.refused.set(bot.id, { avatar, waitMs, until: Date.now() + waitMs })
      this.retryLater()
    } else {
      // The cloud may have taken it before the answer was lost: what it holds is unknown.
      this.sent.delete(bot.id)
      // A real step that came in meanwhile still gets its try for this bot (its own pass skipped it in
      // flight); other bots already had theirs.
      if (stepped || recoveries !== this.recoveries) {
        this.resend(bot.id)
      } else if (signInNeeded || !sentAs) {
        this.owed.add(bot.id)
      } else {
        this.retryLater()
      }
    }
    this.changedWhileSending.delete(bot.id)
    this.pump()
  }
}
