import { parseBotAvatar } from '../../../../shared/bot-avatar'
import type { Bot } from '../../../../shared/bot-types'
import { DEFAULT_BOT_AVATAR_COLOR } from '../../../../shared/bots/bot-avatar-color'
import { wornBotOutfit } from '../../../../shared/bots/bot-avatar-outfit'
import type { BotPreviewSignal } from '../../../../shared/bots/bot-collapsed-preview'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { botSidebarEntryKey } from './bot-sidebar-entry-keys'

/** Only a bot left on no picture or a plain mascot takes a sidebar face; uploads, emoji, tinted or
 *  dressed mascots are the owner's choice and keep their own tile. */
export function botTakesSidebarFace(
  bot: Pick<Bot, 'avatar' | 'avatarColor' | 'avatarOutfit'>
): boolean {
  const tinted =
    Boolean(bot.avatarColor) && bot.avatarColor?.toLowerCase() !== DEFAULT_BOT_AVATAR_COLOR
  if (tinted || wornBotOutfit(bot.avatarOutfit)) {
    return false
  }
  return bot.avatar === null || parseBotAvatar(bot.avatar)?.kind === 'mascot'
}

/** Bots whose face moves: shown here (not a popped-out marker) and signalling; a down host ranks quiet. */
export function botSidebarLiveFaceKeys(
  facts: readonly { bot: { hostId: ExecutionHostId; id: string }; sortSignal: BotPreviewSignal }[],
  poppedOutKeys: ReadonlySet<string>
): ReadonlySet<string> {
  const live = new Set<string>()
  for (const fact of facts) {
    const key = botSidebarEntryKey(fact.bot)
    if (!poppedOutKeys.has(key) && fact.sortSignal !== null) {
      live.add(key)
    }
  }
  return live
}
